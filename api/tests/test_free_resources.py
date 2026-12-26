import copy
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Record, now
from app.free_resources import normalize_payload, public_resources, publish_offers
from app.collection import process_collection, queue_collection
from .conftest import login


def feed():
    return {'count': 3, 'deals': [
        {'id': 'free-api', 'title': 'API 每日赠额', 'type': 'deal', 'vendor': 'Example', 'pricingModel': 'credits',
         'url': 'https://example.com/claim?ref=kept', 'discountInfo': '每天领取 100 积分', 'description': '<script>unsafe</script>',
         'eligibility': '需注册', 'lastSeen': '2026-12-04'},
        {'id': 'paid-offer', 'title': '付费套餐打折', 'type': 'deal', 'pricingModel': 'paid', 'url': 'https://example.com/buy'},
        {'id': 'free-tool', 'title': '普通工具', 'type': 'tool', 'pricingModel': 'free', 'url': 'https://example.com/tool'},
    ]}


def test_source_filter_keeps_real_free_benefits_and_requires_complete_safe_payload():
    rows = normalize_payload(feed())
    assert len(rows) == 1 and rows[0]['sourceId'] == 'free-api'
    assert rows[0]['resourceCategory'] == '每日福利'
    assert rows[0]['url'].endswith('?ref=kept')
    rate_limit = feed()
    rate_limit['deals'][0].update(title='免费 API', category='API服务', discountInfo='每日最多 50 次请求，每分钟 20 次')
    assert normalize_payload(rate_limit)[0]['resourceCategory'] == '免费 API'
    for changed in [
        {**feed(), 'count': 999},
        {**feed(), 'deals': []},
        {**feed(), 'deals': [feed()['deals'][0]] * 3},
    ]:
        with pytest.raises(ValueError): normalize_payload(changed)
    changed = feed(); changed['deals'][0]['url'] = 'javascript:alert(1)'
    with pytest.raises(ValueError): normalize_payload(changed)
    changed = feed(); changed['deals'][0]['expiresAt'] = 'not-a-date'
    with pytest.raises(ValueError): normalize_payload(changed)


def test_collection_publishes_atomically_preserves_edits_and_does_not_resurrect_deletions(client, monkeypatch):
    rows = normalize_payload(feed())
    monkeypatch.setattr('app.free_resources.fetch_offers', lambda: copy.deepcopy(rows))
    with SessionLocal() as db:
        task = db.get(Record, 'free-resource-collection')
        job = queue_collection(db, task)
        job.status = '采集中'; identity = job.id; db.commit()
    process_collection(identity, client=object())
    with SessionLocal() as db:
        assert db.get(Record, identity).status == '已完成'
        assert db.get(Record, identity).data['resourceCount'] == 1
        item = db.scalar(select(Record).where(Record.module == 'free-resources'))
        item_id = item.id
    assert client.get('/api/v1/public/free-resources/').json()['total'] == 1
    login(client)
    response = client.patch('/api/v1/admin/records/free-resources/' + item_id + '/', json={'values': {'name': '人工编辑标题'}})
    assert response.status_code == 200, response.text
    with SessionLocal() as db:
        publish_offers(db, rows, preserve=True); db.commit()
        assert db.get(Record, item_id).name == '人工编辑标题'
    response = client.post('/api/v1/admin/records/free-resources/' + item_id + '/actions/delete/', json={})
    assert response.status_code == 200, response.text
    with SessionLocal() as db:
        publish_offers(db, rows, preserve=False); db.commit()
        assert public_resources(db, 'deals')['total'] == 0
    assert not client.get('/api/v1/admin/records/free-resources/').json()['items']


def test_failed_source_retains_last_success_and_records_error(client, monkeypatch):
    with SessionLocal() as db:
        publish_offers(db, normalize_payload(feed())); db.commit()
        task = db.get(Record, 'free-resource-collection')
        job = queue_collection(db, task); job.status = '采集中'; identity = job.id; db.commit()
    def failed(): raise ValueError('来源数量不完整')
    monkeypatch.setattr('app.free_resources.fetch_offers', failed)
    process_collection(identity, client=object())
    with SessionLocal() as db:
        assert db.get(Record, identity).status == '失败'
        assert public_resources(db, 'deals')['total'] == 1


def test_public_codes_dates_drafts_and_admin_permissions_are_independent_of_points_rewards(client):
    today = (now() + timedelta(hours=8)).date()
    with SessionLocal() as db:
        for identity, kind, status, expires, starts in [
            ('current', 'redeem-codes', '已发布', today.isoformat(), ''),
            ('past', 'giveaways', '已发布', (today-timedelta(days=1)).isoformat(), ''),
            ('future', 'deals', '已发布', '', (today+timedelta(days=1)).isoformat()),
            ('draft', 'redeem-codes', '草稿', '', ''),
        ]:
            db.add(Record(id='free-'+identity, module='free-resources', name=identity, status=status,
                          data={'resourceKind': kind, 'resourceCategory': '新人福利', 'url': 'https://example.com/',
                                'code': 'PUBLIC-CODE', 'expires': expires, 'starts': starts,
                                '_private': 'NEVER-PUBLIC', 'ownerId': 'private-owner'}))
        db.commit()
    codes = client.get('/api/v1/public/free-resources/?kind=redeem-codes')
    assert codes.status_code == 200 and codes.json()['total'] == 1
    assert codes.json()['items'][0]['code'] == 'PUBLIC-CODE'
    assert codes.json()['items'][0]['status'] == '已发布'
    assert 'NEVER-PUBLIC' not in codes.text and 'private-owner' not in codes.text
    assert client.get('/api/v1/public/free-resources/?kind=giveaways').json()['items'][0]['status'] == '已结束'
    assert client.get('/api/v1/public/free-resources/?kind=deals').json()['total'] == 0
    assert client.get('/api/v1/public/free-resources/?kind=invalid').status_code == 422
    assert client.get('/api/v1/admin/records/free-resources/').status_code == 401
    login(client, 'local-reviewer@kugni.com')
    assert client.get('/api/v1/admin/records/free-resources/').status_code == 403
    login(client)
    missing = client.post('/api/v1/admin/records/free-resources/', json={'values': {
        'name': 'code', 'resourceKind': 'redeem-codes', 'resourceCategory': '新人福利',
        'benefit': 'free trial', 'url': 'https://example.com/', 'status': '已发布'}})
    assert missing.status_code == 422
    routes = client.get('/api/v1/public/sitemap/').json()['items']
    assert '/benefits/' not in [r['path'] for r in routes]
    assert all(path in [r['path'] for r in routes] for path in ['/free-resources/', '/free-resources/giveaways/', '/free-resources/redeem-codes/'])
