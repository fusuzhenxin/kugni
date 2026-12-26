import json

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Execution, Record
from app.output_limits import OutputLimitUnavailable, advertised_limit, resolve_budget
from app.probe_protocols import build_request
from app.test_content import output_budget, snapshots
from .conftest import login
from .test_flows import API


@pytest.fixture(autouse=True)
def clear_limit_cache():
    from app.output_limits import _cache
    _cache.clear()
    yield
    _cache.clear()


@pytest.mark.parametrize('protocol', ['OpenAI Chat Completions', 'OpenAI Responses', 'Anthropic Messages', 'Google Gemini'])
@pytest.mark.parametrize('budget', [None, 0])
def test_unlimited_omits_token_parameter_instead_of_sending_null_or_fake_large_number(protocol,budget):
    _,_,body=build_request('https://provider.example','fixture-key',protocol,'gpt-6-test',{'prompt':'test','max_tokens':budget})
    wire=json.dumps(body)
    assert all(key not in wire for key in ['max_tokens','max_completion_tokens','max_output_tokens','maxOutputTokens'])


def test_backend_accepts_unlimited_and_larger_custom_values_and_keeps_question_inheritance(client):
    login(client)
    def edit(module,identity,values):return client.patch(API+'/admin/records/'+module+'/'+identity+'/',json={'values':values})
    changed=edit('test-prompts','test-prompt-pelican',{'maxTokens':0})
    assert changed.status_code==200 and changed.json()['outputLimitLabel']=='无上限'
    assert edit('test-prompts','test-prompt-pelican',{'maxTokens':65536}).status_code==200
    assert edit('candy-questions','candy-question-bag',{'maxTokens':0}).status_code==200
    config={'template':{'maxTokens':10000}}
    assert output_budget(config,{'maxTokens':0}) is None
    assert output_budget(config,{'maxTokens':None})==10000
    assert output_budget(config,{'maxTokens':65536})==65536
    assert output_budget({'template':{'maxTokens':0}}, {'maxTokens':None}) is None


@pytest.mark.parametrize('kind',['糖果测试','鹈鹕测试','模型指纹'])
def test_public_submissions_always_use_provider_output_policy(client,monkeypatch,kind):
    login(client)
    monkeypatch.setattr('app.testing.validate_target',lambda url:None)
    result=client.post(API+'/tests/executions/',json={'baseUrl':'https://provider.example','secret':'isolated-key','model':'gpt-test','protocol':'OpenAI Chat Completions','type':kind})
    assert result.status_code==202,result.text
    with SessionLocal() as db:
        job=db.get(Execution,result.json()['id'])
        assert job.settings['unlimitedOutput'] is True
        if kind!='模型指纹':
            config=job.settings['_testContent'][kind]
            assert config['outputPolicy']=='provider-default' and output_budget(config) is None
            assert config['sourceVersion']!=config['version']
            if kind=='糖果测试': assert all(output_budget(config,q) is None for q in config['questions'])
    assert 'isolated-key' not in json.dumps(result.json())


def test_provider_metadata_satisfies_required_messages_parameter_and_is_cached(monkeypatch):
    calls=[]
    def metadata(method,url,headers=None,body=None,timeout=None):
        calls.append((method,url))
        return {'id':'claude-test','max_input_tokens':200000,'max_tokens':65536}
    monkeypatch.setattr('app.testing.request_target',metadata)
    assert resolve_budget('https://provider.example/v1','fixture-key','Anthropic Messages','claude-test',None)==(65536,'provider-model-metadata')
    assert resolve_budget('https://provider.example/v1','fixture-key','Anthropic Messages','claude-test',None)[0]==65536
    assert len(calls)==1 and calls[0][0]=='GET'
    assert resolve_budget('https://provider.example/v1','fixture-key','Anthropic Messages','claude-test',1000)==(1000,'configured')
    assert advertised_limit({'max_input_tokens':200000,'context_window':200000}) is None


def test_messages_uses_exact_published_model_output_if_endpoint_omits_limits(monkeypatch):
    monkeypatch.setattr('app.testing.request_target',lambda *args,**kw:{'data':[]})
    with SessionLocal() as db:
        db.add(Record(module='model-directory',name='fixture',status='已发布',data={'modelId':'claude-exact','model':{'maxOutputTokens':131072}}))
        db.commit()
    assert resolve_budget('https://provider.example','fixture-key','Anthropic Messages','claude-exact',None)==(131072,'published-model-catalog')


def test_unknown_messages_limit_is_explicit_and_never_replaced_with_context_size(monkeypatch):
    monkeypatch.setattr('app.testing.request_target',lambda *args,**kw:{'context_window':200000})
    assert resolve_budget('https://provider.example','fixture-key','Anthropic Messages','claude-unknown',None)==(None,'provider-default-unreported')


def test_public_candy_and_pelican_use_no_limit_even_when_admin_template_and_questions_are_limited(monkeypatch):
    from app.candy_probe import run_candy
    from app.pelican_probe import run_pelican
    with SessionLocal() as db:
        content=snapshots(db,['糖果测试','鹈鹕测试'],unlimited_output=True)
    calls=[]
    def answer(*args,**kwargs):
        spec=args[4];calls.append(spec)
        return {'text':'<svg><text>test</text></svg>' if 'SVG' in spec['prompt'] else 'B','elapsedMs':1,'usage':{},'reportedModel':'gpt-test','streamed':True}
    monkeypatch.setattr('app.candy_probe.request_probe',answer)
    monkeypatch.setattr('app.pelican_probe.request_probe',answer)
    run_candy('','','','',count=1,test_config=content['糖果测试'])
    run_pelican('','','','',test_config=content['鹈鹕测试'])
    assert len(calls)==2 and all(c['max_tokens'] is None for c in calls)


def test_public_fingerprint_removes_fixed_8192_budget(monkeypatch):
    from app.candy_probe import run_fingerprint
    calls=[]
    def answer(*args,**kwargs):
        calls.append(args[4])
        return {'text':','.join(['42']*332),'elapsedMs':1,'reportedModel':'gpt-test','usage':{}}
    monkeypatch.setattr('app.candy_probe.request_probe',answer)
    run_fingerprint('','','','',unlimited_output=True)
    assert len(calls)==3 and all(c['max_tokens'] is None for c in calls)


@pytest.mark.parametrize('protocol',['OpenAI Chat Completions','OpenAI Responses','Google Gemini','Anthropic Messages'])
def test_real_stream_adapter_omits_budget_or_uses_advertised_messages_max(monkeypatch,protocol):
    from .test_long_streaming import event, transport
    from app.streaming import stream_model
    if protocol=='Anthropic Messages':
        pieces=[event({'type':'content_block_delta','delta':{'text':'OK'}}),event({'type':'message_stop'})]
        monkeypatch.setattr('app.testing.request_target',lambda *args,**kw:{'max_tokens':65536})
    elif protocol=='Google Gemini':pieces=[event({'candidates':[{'content':{'parts':[{'text':'OK'}]},'finishReason':'STOP'}]})]
    elif protocol=='OpenAI Responses':pieces=[event({'type':'response.output_text.delta','delta':'OK'}),event({'type':'response.completed','response':{}})]
    else:pieces=[event({'choices':[{'delta':{'content':'OK'},'finish_reason':'stop'}]})]
    state=transport(monkeypatch,pieces)
    reply=stream_model('https://provider.example','fixture-key',protocol,'gpt-test',max_tokens=None)
    wire=json.loads(state['requests'][0].content)
    assert reply['text']=='OK' and reply['streamed']
    if protocol=='Anthropic Messages':
        assert wire['max_tokens']==65536 and reply['outputLimitSource']=='provider-model-metadata'
    else:assert all(name not in json.dumps(wire) for name in ['max_tokens','max_completion_tokens','max_output_tokens','maxOutputTokens'])


def test_messages_gateway_can_choose_its_default_without_published_metadata(monkeypatch):
    from .test_long_streaming import event, transport
    from app.streaming import stream_model
    monkeypatch.setattr('app.testing.request_target',lambda *args,**kw:{})
    state=transport(monkeypatch,[event({'type':'content_block_delta','delta':{'text':'OK'}}),event({'type':'message_stop'})])
    reply=stream_model('https://provider.example','fixture-key','Anthropic Messages','unknown-model',max_tokens=None)
    assert reply['text']=='OK' and 'max_tokens' not in json.loads(state['requests'][0].content)


def test_required_messages_budget_is_explained_when_provider_does_not_publish_it(monkeypatch):
    import httpx
    from urllib.parse import urlparse
    from app import streaming
    monkeypatch.setattr('app.testing.request_target',lambda *args,**kw:{})
    monkeypatch.setattr('app.testing.validate_target',lambda url:(urlparse(url),'93.184.216.34'))
    original=httpx.AsyncClient
    async def respond(request):return httpx.Response(400,json={'error':{'message':'max_tokens: field required'}})
    monkeypatch.setattr(streaming.httpx,'AsyncClient',lambda **kw:original(transport=httpx.MockTransport(respond),**kw))
    with pytest.raises(OutputLimitUnavailable,match='未公布模型最大输出量'):
        streaming.stream_model('https://provider.example','fixture-key','Anthropic Messages','unknown-model',max_tokens=None)
