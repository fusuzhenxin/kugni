import json
import re

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Execution, Record, Report, Role, User
from app.security import password_hash
from app.test_content import read_snapshot, seed_content, render_prompt
from .conftest import login
from .test_flows import API, create


def question(**changes):
    return {'name':'自定义逻辑题','category':'数量关系','question':'测试数值 2 + 2 = ?','optionA':'3','optionB':'4',
            'optionC':'5','optionD':'6','correctAnswer':'B','explanation':'PRIVATE-GRADING-NOTE-ONLY',
            'sort':0,'status':'启用',**changes}


def edit(client, module, identity, **values):
    return client.patch(f'{API}/admin/records/{module}/{identity}/',json={'values':values})


def only_one(client):
    login(client)
    rows=client.get(API+'/admin/records/candy-questions/?page_size=100').json()['items']
    result=client.post(API+'/admin/records/candy-questions/bulk/',json={'ids':[r['id'] for r in rows], 'action':'edit','values':{'status':'停用'}})
    assert result.status_code==200,result.text
    return create(client,'candy-questions',question())


def test_admin_modules_defaults_sort_and_seeding_does_not_resurrect_deleted_question(client):
    login(client)
    context=client.get(API+'/admin/context/').json()
    modules={m['key']:m for m in context['modules']}
    assert modules['test-prompts']['actions']==['view','edit']
    assert modules['test-prompts']['bulkActions']==[]
    category=next(f for f in modules['candy-questions']['fields'] if f['key']=='category')
    assert not category.get('source') and category['options'][0]=='迷惑辨析'
    rows=client.get(API+'/admin/records/candy-questions/?page_size=100').json()
    assert rows['total']==20 and rows['items'][0]['id']=='candy-question-bag'
    prompts=client.get(API+'/admin/records/test-prompts/').json()['items']
    assert {r['slug'] for r in prompts}=={'candy','pelican'}
    assert edit(client,'candy-questions','candy-question-bag',name='保留人工编辑').status_code==200
    removed=rows['items'][1]['id']
    assert client.post(API+'/admin/records/candy-questions/'+removed+'/actions/delete/',json={}).status_code==200
    with SessionLocal() as db:
        seed_content(db);db.commit()
        assert db.get(Record,'candy-question-bag').name=='保留人工编辑'
        assert db.get(Record,removed) is None


def test_public_metadata_tracks_enabled_questions_without_answers_or_templates(client):
    row=only_one(client)
    metadata=client.get(API+'/public/catalog/').json()['testContent']['candy']
    assert metadata['total']==1 and metadata['countChoices']==[1] and metadata['categoryOrder']==[1]
    public=json.dumps(metadata)
    assert 'PRIVATE-GRADING' not in public and 'correctAnswer' not in public and 'promptTemplate' not in public
    assert edit(client,'candy-questions',row['id'],status='停用').status_code==200
    assert client.get(API+'/public/catalog/').json()['testContent']['candy']['total']==0


@pytest.mark.parametrize('changes',[
    {'correctAnswer':'Z'},{'optionC':'4'},{'sort':1.5},{'maxTokens':15},{'maxTokens':1.5},
    {'category':'enterprise'},{'question':{}},{'name':'x'*241},
])
def test_question_validation_rejects_unusable_grading_data(client,changes):
    login(client)
    result=client.post(API+'/admin/records/candy-questions/',json={'values':question(**changes)})
    assert result.status_code==422,result.text


def test_template_validation_and_reserved_identity(client):
    login(client)
    for template in ['missing variables','{question} {options} {correctAnswer}','{question}']:
        assert edit(client,'test-prompts','test-prompt-candy',promptTemplate=template).status_code==422
    assert edit(client,'test-prompts','test-prompt-pelican',promptTemplate='生成SVG').status_code==422
    assert edit(client,'test-prompts','test-prompt-pelican',slug='candy').status_code==422
    assert edit(client,'test-prompts','test-prompt-pelican',status='停用').status_code==422
    assert client.post(API+'/admin/records/test-prompts/test-prompt-candy/actions/delete/',json={}).status_code==403
    assert edit(client,'test-prompts','test-prompt-candy',promptTemplate='{question}\n{options}',maxTokens=1024).status_code==200


def test_permissions_enforced_for_question_and_prompt_changes(client):
    login(client)
    with SessionLocal() as db:
        db.add(Role(id='test-content-reader',code='test-content-reader',name='题库只读',surface='platform',scope='all',permissions=[
            'platform.candy-questions.read','platform.candy-questions.view','platform.test-prompts.read','platform.test-prompts.view']))
        db.flush()
        db.add(User(id='test-content-reader',email='test-content-reader@example.com',name='题库只读',role_id='test-content-reader',password_hash=password_hash('KugniTest!2026')))
        db.commit()
    login(client,'test-content-reader@example.com')
    assert client.get(API+'/admin/records/test-prompts/').status_code==200
    assert edit(client,'test-prompts','test-prompt-pelican',maxTokens=1024).status_code==403
    assert client.post(API+'/admin/records/candy-questions/',json={'values':question()}).status_code==403
    assert client.post(API+'/admin/records/candy-questions/candy-question-bag/actions/delete/',json={}).status_code==403
    login(client,'local-publisher@kugni.com')
    assert client.get(API+'/admin/records/test-prompts/').status_code==403


def test_queued_candy_uses_original_question_answer_and_prompt_after_edit(client,monkeypatch):
    from app.worker import claim_job,run_job
    row=only_one(client)
    assert edit(client,'test-prompts','test-prompt-candy',promptTemplate='ORIGINAL-TEMPLATE\n{question}\n{options}',maxTokens=1024).status_code==200
    monkeypatch.setattr('app.testing.validate_target',lambda url: None)
    submitted=client.post(API+'/tests/executions/',json={'baseUrl':'https://example.test','secret':'isolated-config-key','model':'gpt-test','protocol':'OpenAI Chat Completions','type':'糖果测试','questionCount':1})
    assert submitted.status_code==202,submitted.text
    identity=submitted.json()['id']
    with SessionLocal() as db:
        snapshot=db.get(Execution,identity).settings['_testContent']['糖果测试']
        original_version=snapshot['version']
    assert edit(client,'candy-questions',row['id'],correctAnswer='C',question='这是之后修改的题目',status='停用').status_code==200
    assert edit(client,'test-prompts','test-prompt-candy',promptTemplate='CHANGED-TEMPLATE\n{question}\n{options}',maxTokens=2048).status_code==200
    calls=[]
    def answer(*args,**kwargs):
        calls.append((args[4],kwargs))
        return {'text':'B','elapsedMs':1,'usage':{},'reportedModel':'gpt-test','streamed':True}
    monkeypatch.setattr('app.candy_probe.request_probe',answer)
    assert claim_job()==identity
    run_job(identity)
    assert calls[0][0]['prompt'].startswith('ORIGINAL-TEMPLATE')
    assert 'PRIVATE-GRADING-NOTE-ONLY' not in calls[0][0]['prompt'] and '这是之后修改' not in calls[0][0]['prompt']
    assert calls[0][0]['max_tokens'] is None and calls[0][1]['stream']
    with SessionLocal() as db:
        report=db.scalar(select(Report).where(Report.execution_id==identity))
        assert report.score==100 and report.evidence['samples'][0]['expected']=='B'
        assert report.evidence['configuration']['version']==original_version
        assert report.evidence['samples'][0]['requestPrompt']==calls[0][0]['prompt']
    public=client.get(API+'/tests/executions/'+identity+'/').json()
    assert '_testContent' not in public and 'isolated-config-key' not in json.dumps(public)


def test_current_config_new_answer_is_used_by_new_run_and_snapshot_is_copied(client,monkeypatch):
    from app.candy_probe import run_candy
    row=only_one(client)
    assert edit(client,'candy-questions',row['id'],correctAnswer='C').status_code==200
    with SessionLocal() as db: snapshot=read_snapshot(db,'糖果测试')
    monkeypatch.setattr('app.candy_probe.request_probe',lambda *args,**kw:{'text':'C','elapsedMs':1,'usage':{},'reportedModel':'gpt-test'})
    score,evidence=run_candy('', '', '', '', count=1, test_config=snapshot)
    assert score==100 and evidence['samples'][0]['expected']=='C'
    assert 'answer' not in snapshot['questions'][0]


def test_configured_pelican_prompt_budget_reference_and_versions(client,monkeypatch):
    from app.pelican_probe import run_pelican
    login(client)
    assert edit(client,'test-prompts','test-prompt-pelican',promptTemplate='CUSTOM-SVG {verification_code}',maxTokens=8192,referenceNotes='参考：骑车循环动画').status_code==200
    with SessionLocal() as db: snapshot=read_snapshot(db,'鹈鹕测试')
    assert edit(client,'test-prompts','test-prompt-pelican',promptTemplate='NEXT-SVG {verification_code}').status_code==200
    calls=[]
    def answer(*args,**kwargs):
        calls.append(args[4]);code=re.search(r'[A-F0-9]{6}',args[4]['prompt'])[0]
        return {'text':'<svg><text>'+code+'</text></svg>','usage':{},'streamed':True}
    monkeypatch.setattr('app.pelican_probe.request_probe',answer)
    _,evidence=run_pelican('', '', '', '', test_config=snapshot)
    assert evidence['success'] and evidence['codePresent'] and calls[0]['max_tokens']==8192
    assert evidence['requestPrompt'].startswith('CUSTOM-SVG ')
    assert evidence['referenceNotes']=='参考：骑车循环动画' and evidence['configuration']['version']==snapshot['version']
    assert '参考：' not in calls[0]['prompt']
    assert render_prompt('{question} {options}',{'question':'literal {options}','options':'A. 1'})=='literal {options} A. 1'


def test_public_rejects_stale_count_and_empty_bank_without_creating_execution(client,monkeypatch):
    row=only_one(client)
    monkeypatch.setattr('app.testing.validate_target',lambda url:None)
    body={'baseUrl':'https://example.test','secret':'isolated-key','model':'gpt-test','type':'糖果测试','questionCount':5}
    assert client.post(API+'/tests/executions/',json=body).status_code==409
    assert edit(client,'candy-questions',row['id'],status='停用').status_code==200
    assert client.post(API+'/tests/executions/',json={**body,'questionCount':1}).status_code==409
    with SessionLocal() as db: assert not list(db.scalars(select(Execution)))


def test_scheduled_plan_freezes_both_test_configurations_and_checks_edit_version(client):
    from app.testing import queue_plan
    login(client)
    protocol='OpenAI Chat Completions'
    with SessionLocal() as db:
        key=Record(id='configuration-key',module='test-keys',name='Key',status='启用',data={'station':'s','protocols':[protocol], 'discoveredModels':[{'id':'gpt-test','protocol':protocol}]})
        plan=Record(id='configuration-plan',module='plans',name='计划',data={'station':'s','bindings':[{'keyId':key.id,'protocol':protocol,'models':['gpt-test']}], 'items':['糖果测试','鹈鹕测试']})
        db.add_all([key,plan]);db.flush()
        job=queue_plan(db,'admin-root',plan)
        snapshot=job.settings['_testContent']
        assert set(snapshot)=={'糖果测试','鹈鹕测试'}
        assert len(snapshot['糖果测试']['questions'])==20
        original=snapshot['鹈鹕测试']['version']
        identity=job.id;db.commit()
    row=client.get(API+'/admin/records/test-prompts/test-prompt-pelican/').json()
    assert edit(client,'test-prompts',row['id'],version=row['version'],maxTokens=2048).status_code==200
    assert edit(client,'test-prompts',row['id'],version=row['version'],maxTokens=4096).status_code==409
    with SessionLocal() as db:
        assert db.get(Execution,identity).settings['_testContent']['鹈鹕测试']['version']==original
        assert read_snapshot(db,'鹈鹕测试')['version']!=original
