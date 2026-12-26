from datetime import timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.models import Execution, Record, Report, now


def test_detail_statistics_use_all_public_reports_and_real_verdicts_without_raw_evidence(client):
    at = now()
    with SessionLocal() as db:
        station = db.scalar(select(Record).where(Record.module == 'stations', Record.status == '已收录'))
        station_id, slug = station.id, station.slug
        execution = Execution(name='detail evidence test', settings={}, targets=[])
        db.add(execution); db.flush()
        for i in range(20):
            db.add(Report(id=f'detail-{i:02}', execution_id=execution.id, station_id=station_id,
                          model='gpt-detail', test_type='中转站检测', score=0 if i == 0 else 90,
                          status='已通过', visibility='公开可见', created_at=at - timedelta(hours=i + 1),
                          evidence={'verdict': '未通过' if i == 0 else '通过', 'success': True,
                                    'ttftMs': i * 10, 'checks': [{'label': '协议校验', 'status': 'fail' if i == 0 else 'pass'}],
                                    'samples': [{'secret': 'DO-NOT-EXPOSE-RAW'}]}))
        extras = [
            ('unknown', 2, '已通过', '公开可见', 99, {'success': True}),
            ('older', 40, '已通过', '公开可见', 85, {'verdict': '通过'}),
            ('expired', 61, '已通过', '公开可见', 85, {}),
            ('pending', 1, '待审核', '公开可见', 99, {}),
            ('private', 1, '已通过', '内部可见', 99, {}),
        ]
        for identity, days, status, visibility, score, evidence in extras:
            db.add(Report(id='detail-'+identity, execution_id=execution.id, station_id=station_id,
                          model='gpt-other', test_type='中转站检测', score=score, status=status,
                          visibility=visibility, evidence=evidence, created_at=at-timedelta(days=days)))
        db.commit()
    response = client.get('/api/v1/public/stations/' + slug + '/')
    assert response.status_code == 200
    evidence = response.json()['testEvidence']
    assert evidence['total30'] == 21 and evidence['total60'] == 22
    assert evidence['passed30'] == 19 and evidence['evaluated30'] == 20
    assert evidence['medianScore30'] == 90
    assert evidence['models'][0]['count'] == 20
    assert evidence['models'][0]['latest']['href'].endswith('/detail-00/')
    assert evidence['models'][0]['latest']['score'] == 0
    assert evidence['models'][1]['unknown'] == 1
    assert evidence['failures'] == [{'label': '协议校验', 'count': 1}]
    assert len(evidence['latencyHistory']) == 20
    assert 'DO-NOT-EXPOSE-RAW' not in response.text
    assert all(item['id'] not in ['detail-expired', 'detail-pending', 'detail-private'] for item in evidence['reports'])


def test_detail_keeps_unscored_fingerprint_and_artwork_reports_separate_from_scores(client):
    with SessionLocal() as db:
        station = db.scalar(select(Record).where(Record.module == 'stations', Record.status == '已收录'))
        slug = station.slug
        job = Execution(name='special detail reports', settings={}, targets=[])
        db.add(job); db.flush()
        for identity, kind, score, evidence in [
            ('fingerprint', '模型指纹', 99, {'success': True, 'fingerprint': {'prediction': 'gpt-candidate', 'usedOutputs': 3, 'probability': .9}}),
            ('pelican', '鹈鹕测试', None, {'success': True}),
            ('candy', '糖果测试', 0, {'correct': 0, 'total': 20}),
        ]:
            db.add(Report(id='special-'+identity, execution_id=job.id, station_id=station.id,
                          model='gpt-special', test_type=kind, score=score, evidence=evidence,
                          status='已通过', visibility='公开可见'))
        db.commit()
    data = client.get('/api/v1/public/stations/' + slug + '/').json()['testEvidence']
    assert data['total30'] == 1 and data['total60'] == 3 and data['medianScore30'] == 0
    assert data['fingerprint'][0]['score'] is None
    assert data['fingerprint'][0]['href'].endswith('/special-fingerprint/')
    assert data['pelican'][0]['artworkUrl'] == '/api/v1/public/reports/special-pelican/artwork/'
    assert data['candy'][0]['correct'] == 0 and data['candy'][0]['total'] == 20
