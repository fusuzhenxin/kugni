from datetime import timedelta

from app.db import SessionLocal
from app.models import Execution, Report, now


def test_home_feed_filters_before_limit_keeps_zero_and_excludes_private_unscored_reports(client):
    at = now()
    with SessionLocal() as db:
        job = Execution(name='recent scores fixture', settings={}, targets=[])
        db.add(job); db.flush()
        for index, score in enumerate([0, 35, 60, 80, 95, 100, 90]):
            db.add(Report(id=f'scored-{index}', execution_id=job.id, model=f'model-{index}',
                          test_type='糖果测试' if index == 0 else '中转站检测', status='已通过', visibility='公开可见',
                          score=score, created_at=at - timedelta(minutes=index + 1), evidence={'raw': 'never-in-feed'}))
        # More than the feed limit of newer entries reproduce the reported bug.
        for index in range(8):
            db.add(Report(id=f'unscored-{index}', execution_id=job.id, model='model-unscored', test_type='模型指纹',
                          status='已通过', visibility='公开可见', score=None, created_at=at, evidence={'scored': False}))
        for identity, status, visibility, score, kind in [
            ('internal', '已通过', '内部可见', 99, '中转站检测'),
            ('pending', '待审核', '公开可见', 99, '中转站检测'),
            ('hidden', '已隐藏', '公开可见', 99, '中转站检测'),
            ('out-of-range', '已通过', '公开可见', 101, '糖果测试'),
            ('negative', '已通过', '公开可见', -1, '糖果测试'),
            ('fingerprint-legacy', '已通过', '公开可见', 99, '模型指纹'),
        ]:
            db.add(Report(id=identity, execution_id=job.id, model='excluded', test_type=kind, status=status,
                          visibility=visibility, score=score, created_at=at))
        db.commit()
    response = client.get('/api/v1/public/reports/')
    assert response.status_code == 200
    rows = response.json()['items']
    assert [r['id'] for r in rows] == [f'scored-{index}' for index in range(6)]
    assert rows[0]['score'] == 0 and rows[0]['type'] == '糖果测试'
    assert 'never-in-feed' not in response.text and all('evidence' not in r for r in rows)
    # The change only affects the homepage feed; unscored reports stay public.
    assert client.get('/api/v1/public/reports/unscored-0/').status_code == 200
