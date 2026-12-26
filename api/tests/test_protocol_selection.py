import json
import httpx
import pytest
from app.protocol_selection import CHAT, RESPONSES, MESSAGES, GEMINI, preferred_protocol, advertised_protocols, discover_auto, resolve_auto
from .test_detection_parity import rich_server
from .conftest import login
from .test_flows import API


@pytest.mark.parametrize('base,model,expected', [
    ('https://relay.example/v1','gpt-6.2-astra',CHAT),
    ('https://relay.example/v1','vendor/claude-opus-5-5',MESSAGES),
    ('https://relay.example/v1','google/gemini-3-pro',GEMINI),
    ('https://relay.example/v1','gpt-6-codex',RESPONSES),
    ('https://relay.example/v1','deepseek-chat',CHAT),
    ('https://relay.example/v1/chat/completions','claude-sonnet-5-5',CHAT),
    ('https://relay.example/v1/responses','gpt-6.2-astra',RESPONSES),
    ('https://relay.example/v1/messages','custom-alias',MESSAGES),
    ('https://api.anthropic.com','custom-alias',MESSAGES),
    ('https://generativelanguage.googleapis.com','custom-alias',GEMINI),
])
def test_model_and_explicit_endpoint_select_format(base, model, expected):
    assert preferred_protocol(base, model) == expected


def test_source_metadata_supports_compatible_and_native_formats():
    assert advertised_protocols({'supported_endpoint_types':['openai','anthropic','openai_response','unknown']}) == [CHAT,MESSAGES,RESPONSES]
    assert advertised_protocols({'supported_protocols':{'gemini':{},'openai':{}}}) == [GEMINI,CHAT]
    assert advertised_protocols({'supported_endpoints':'/v1/responses'}) == [RESPONSES]
    assert advertised_protocols({'supported_endpoint_types':None}) == []


def test_compatible_relay_overrides_family_without_paid_probe(monkeypatch):
    calls=[]
    def get(method,url,headers=None,body=None,timeout=30):
        calls.append((method,url,headers,body,timeout))
        return {'data':[{'id':'claude-opus-5-5','supported_endpoint_types':['openai']} ]}
    monkeypatch.setattr('app.testing.request_target',get)
    protocol,method=resolve_auto('https://relay.example/v1','fixture-secret','claude-opus-5-5')
    assert protocol==CHAT and method=='model-list'
    assert len(calls)==1 and calls[0][0]=='GET' and calls[0][3] is None and calls[0][4]==10


def test_auto_discovery_uses_compatible_auth_when_native_list_rejects_it(monkeypatch):
    calls=[]
    def get(method,url,headers=None,body=None,timeout=30):
        calls.append(headers)
        if 'x-api-key' in headers:
            response=httpx.Response(401,request=httpx.Request(method,url))
            raise httpx.HTTPStatusError('unauthorized',request=response.request,response=response)
        return {'data':[{'id':'claude-test'}]}
    monkeypatch.setattr('app.testing.request_target',get)
    rows,errors=discover_auto('https://relay.example/v1','fixture-secret','claude-test')
    assert not errors and rows[0]['protocol']==CHAT
    assert len(calls)==2 and calls[1]['Authorization']=='Bearer fixture-secret'


def test_auto_discovery_parses_native_gemini_models(monkeypatch):
    calls=[]
    def get(method,url,headers=None,body=None,timeout=30):
        calls.append(url)
        return {'models':[{'name':'models/gemini-3-pro','supportedGenerationMethods':['generateContent']} ]}
    monkeypatch.setattr('app.testing.request_target',get)
    rows,errors=discover_auto('https://google.example','fixture-secret','gemini-3-pro')
    assert rows[0]['id']=='gemini-3-pro' and rows[0]['protocol']==GEMINI and not errors
    assert len(calls)==1 and calls[0].endswith('/v1beta/models')


@pytest.mark.parametrize('status',[403,429,503])
def test_metadata_limits_are_not_retried_with_every_format(monkeypatch,status):
    calls=[]
    def get(method,url,headers=None,body=None,timeout=30):
        calls.append(url)
        response=httpx.Response(status,request=httpx.Request(method,url))
        raise httpx.HTTPStatusError('blocked',request=response.request,response=response)
    monkeypatch.setattr('app.testing.request_target',get)
    rows,errors=discover_auto('https://relay.example/v1','fixture-secret','claude-test')
    assert not rows and len(calls)==1 and errors[0]['status']==status


def test_missing_model_metadata_uses_selected_name_without_test_call(monkeypatch):
    monkeypatch.setattr('app.testing.request_target',lambda *a,**k:{'data':[{'id':'another-model'}]})
    assert resolve_auto('https://relay.example/v1','fixture-secret','gpt-6-codex')==(RESPONSES,'model-name')


def test_auto_public_job_runs_resolved_format_and_records_it(client,rich_server,monkeypatch):
    from app.testing import request_target
    from app.worker import claim_job,run_job
    login(client)
    base,calls,_=rich_server
    def metadata(method,url,headers=None,body=None,timeout=30):
        if method=='GET': return {'data':[{'id':'claude-test','supported_endpoint_types':['openai']} ]}
        return request_target(method,url,headers,body,timeout)
    monkeypatch.setattr('app.testing.request_target',metadata)
    response=client.post(API+'/tests/executions/',json={'baseUrl':base,'secret':'auto-private-fixture','model':'claude-test'})
    assert response.status_code==202
    identity=response.json()['id']
    assert client.get(API+'/tests/executions/'+identity+'/').json()['protocol']==MESSAGES
    assert claim_job()==identity
    run_job(identity)
    job=client.get(API+'/tests/executions/'+identity+'/').json()
    assert job['status']=='completed' and job['protocol']==CHAT
    evidence=job['reports'][0]['evidence']
    assert evidence['protocol']==CHAT and evidence['protocolSelection']=={'mode':'auto','method':'model-list','protocol':CHAT}
    assert len(evidence['checks'])==14 and len(calls)>=10
    assert 'auto-private-fixture' not in json.dumps(job)


def test_cancel_during_auto_selection_prevents_model_requests(client,rich_server,monkeypatch):
    from app.worker import claim_job,run_job
    login(client)
    base,calls,_=rich_server
    response=client.post(API+'/tests/executions/',json={'baseUrl':base,'secret':'cancel-auto-fixture','model':'claude-test'})
    identity=response.json()['id']
    def resolve(*args):
        assert client.post(API+'/tests/executions/'+identity+'/cancel/').status_code==200
        return CHAT,'model-list'
    monkeypatch.setattr('app.protocol_selection.resolve_auto',resolve)
    assert claim_job()==identity
    run_job(identity)
    job=client.get(API+'/tests/executions/'+identity+'/').json()
    assert job['status']=='cancelled' and job['finishedAt'] and not calls and not job['reports']
    assert 'cancel-auto-fixture' not in json.dumps(job)
