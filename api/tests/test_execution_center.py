import json
from datetime import timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.models import Execution, Record, Report, Role, User, now
from app.security import password_hash
from .conftest import login

API = '/api/v1'


def prepare(client):
    owner = login(client)['id']
    with SessionLocal() as db:
        station = db.scalar(select(Record).where(Record.module == 'stations', Record.status == '已收录'))
        sid = station.id
        db.add_all([
            Record(id='center-plan', module='plans', name='多 Key 计划', owner_id=owner),
            Record(id='other-plan', module='plans', name='其他计划', owner_id=owner),
            Record(id='center-key-a', module='test-keys', name='Key A', data={'secret': 'never-expose'}),
            Record(id='center-key-b', module='test-keys', name='Key B'),
        ])
        db.flush()
        targets = [dict(keyId='center-key-' + suffix, model='same-model', station=sid, items=['中转站检测'], protocol='OpenAI Responses', secret='never-expose') for suffix in ['a', 'b']]
        for jid, plan in [('center-run', 'center-plan'), ('other-run', 'other-plan')]:
            db.add(Execution(id=jid, plan_id=plan, owner_id=owner, name=jid, targets=targets, total=2, completed=2, status='completed', settings={'ephemeralSecret': 'never-expose', 'baseUrl': 'https://private-endpoint.invalid', 'unexpectedCredential': 'never-expose', 'publishPolicy': '审核后公开'}, started_at=now() - timedelta(seconds=15), finished_at=now()))
        db.flush()
        evidence = {'success': True, 'requestCount': 12, 'elapsedMs': 14000, 'checks': [{'id': 'protocol', 'label': '协议识别', 'status': 'pass', 'summary': '匹配 Responses'}], '_executionTarget': {'keyId': 'center-key-b', 'keyName': 'Key B'}, 'samples': []}
        db.add_all([
            Report(id='center-report', execution_id='center-run', owner_id=owner, station_id=sid, model='same-model', test_type='中转站检测', score=82, evidence=evidence),
            Report(id='legacy-report', execution_id='center-run', owner_id=owner, model='same-model', test_type='中转站检测', evidence={'success': True}),
        ])
        db.commit()
    return owner, sid


def test_history_filter_export_and_evidence_do_not_leak_keys(client):
    _, sid = prepare(client)
    result = client.get(API + '/admin/records/executions/?plan_id=center-plan').json()
    assert result['total'] == 1 and result['items'][0]['id'] == 'center-run'
    assert result['items'][0]['station']
    exported = client.get(API + '/admin/records/executions/?plan_id=center-plan&export=true').text
    assert 'center-run' in exported and 'other-run' not in exported
    detail = client.get(API + '/admin/records/executions/center-run/').json()
    assert detail['targets'][0]['keyName'] == 'Key A'
    assert detail['targets'][1]['keyName'] == 'Key B'
    assert detail['completed'] == 2 and detail['total'] == 2
    reports = {r['id']: r for r in detail['reports']}
    assert reports['center-report']['routing']['keyName'] == 'Key B'
    assert reports['legacy-report']['routing'] is None  # Ambiguous historical multi-Key result.
    assert reports['center-report']['evidence']['checks'][0]['status'] == 'pass'
    assert 'never-expose' not in json.dumps(detail)
    assert 'private-endpoint.invalid' not in json.dumps(detail)
    assert client.get(API + '/admin/records/reports/?execution_id=center-run').json()['total'] == 2
    assert client.get(API + '/admin/records/executions/?plan_id=missing').status_code == 404
    assert client.get(API + '/admin/records/stations/?plan_id=center-plan').status_code == 422


def test_report_station_links_and_review_privacy(client):
    _, sid = prepare(client)
    report = client.get(API + '/tests/reports/center-report/').json()
    assert report['station']['id'] == sid
    assert report['station']['url'].startswith('https://')
    assert '_executionTarget' not in report['evidence']
    assert client.get(API + '/tests/reports/legacy-report/').json()['station'] is None
    assert client.get(API + '/public/reports/center-report/').status_code == 404
    rejected = client.post(API + '/admin/records/reports/center-report/actions/reject/', json={'values': {'reviewNote': '需要复核'}})
    assert rejected.status_code == 200
    with SessionLocal() as db:
        assert db.get(Report, 'center-report').evidence['_review']['note'] == '需要复核'
    approved = client.post(API + '/admin/records/reports/center-report/actions/approve/', json={})
    assert approved.status_code == 200
    public = client.get(API + '/public/reports/center-report/').json()
    assert public['station']['id'] == sid
    assert not any(k.startswith('_') for k in public['evidence'])
    with SessionLocal() as db:
        s = db.get(Record, sid)
        s.data = {**s.data, 'domain': 'javascript:alert(1)'}
        db.commit()
    assert client.get(API + '/public/reports/center-report/').json()['station'] is None


def test_execution_and_history_respect_own_scope_and_independent_report_permission(client):
    prepare(client)
    with SessionLocal() as db:
        db.add(Role(id='center-reader', name='本人执行', code='center-reader', surface='platform', scope='own', permissions=['platform.executions.read', 'platform.executions.view', 'platform.plans.view']))
        db.flush()
        db.add(User(id='center-reader', name='本人读者', email='center-reader@example.com', password_hash=password_hash('KugniTest!2026'), role_id='center-reader'))
        db.flush()
        db.add(Execution(id='reader-run', owner_id='center-reader', name='本人执行', targets=[], total=0))
        db.commit()
    login(client, email='center-reader@example.com')
    assert client.get(API + '/admin/records/executions/center-run/').status_code == 404
    assert client.get(API + '/admin/records/executions/?plan_id=center-plan').status_code == 404
    own = client.get(API + '/admin/records/executions/reader-run/').json()
    assert own['reportsAvailable'] is False and own['reports'] == []
    assert client.get(API + '/admin/records/executions/').json()['total'] == 1


def test_worker_persists_exact_key_for_duplicate_model_targets(client, monkeypatch):
    from app.models import Credential
    from app.security import encrypt
    from app.worker import run_job
    prepare(client)
    with SessionLocal() as db:
        job = db.get(Execution, 'center-run')
        job.status, job.completed = 'running', 0
        job.settings = {'concurrency': 2, 'publishPolicy': '审核后公开'}
        for suffix in ['a', 'b']:
            key = db.get(Record, 'center-key-' + suffix)
            key.status, key.data = '启用', {'baseUrl': 'https://fixture.invalid'}
            db.add(Credential(id=key.id, encrypted_secret=encrypt('isolated-fixture-key'), fingerprint='fixture'))
        db.commit()
    monkeypatch.setattr('app.worker.perform_test', lambda *args: (80, {'success': True, 'requestCount': 1}))
    run_job('center-run')
    with SessionLocal() as db:
        rows = list(db.scalars(select(Report).where(Report.execution_id == 'center-run')))
        routed = [r.evidence['_executionTarget'] for r in rows if r.id not in ['center-report', 'legacy-report']]
        assert {(r['keyId'], r['keyName']) for r in routed} == {('center-key-a', 'Key A'), ('center-key-b', 'Key B')}
        assert db.get(Execution, 'center-run').status == 'completed'
