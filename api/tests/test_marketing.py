import json
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.models import Credential, Ledger, Record, User, Wallet, now
from app.member import redeem
from app.marketing import today
from fastapi import HTTPException
from .conftest import login, register
from .test_flows import create, API


def announcement_edit(client, **values):
    return client.patch(API + '/admin/records/site-announcement/site-announcement-main/', json={'values': values})


def test_announcement_preview_data_enable_dates_version_and_validation(client):
    response = client.get(API + '/public/announcement/')
    assert response.json() == {'announcement': None}
    assert response.headers['cache-control'] == 'no-store'
    login(client)
    assert announcement_edit(client, status='启用').status_code == 422
    assert announcement_edit(client, name='新奖品上线', body='可以兑换新的开发者权益。', date=today(), buttonText='去兑换', buttonUrl='/account/points/', status='启用', delaySeconds=2, repeatMode='每隔一段时间', repeatHours=12).status_code == 200
    public = client.get(API + '/public/announcement/').json()['announcement']
    assert public['name'] == '新奖品上线' and public['delaySeconds'] == 2 and public['repeatHours'] == 12
    assert not {'ownerId', 'created', 'updated', 'note'} & public.keys()
    version = public['version']
    assert announcement_edit(client, delaySeconds=3).status_code == 200
    assert client.get(API + '/public/announcement/').json()['announcement']['version'] == version
    assert announcement_edit(client, body='已更新的奖品公告。').status_code == 200
    assert client.get(API + '/public/announcement/').json()['announcement']['version'] != version
    for values in [{'buttonUrl': 'javascript:alert(1)'}, {'buttonUrl': '//evil.example/'}, {'icon': 'https://untrusted.example/a.png'}, {'repeatHours': 0}, {'delaySeconds': 301}]:
        assert announcement_edit(client, **values).status_code == 422
    future = (now() + timedelta(days=2)).date().isoformat()
    assert announcement_edit(client, start=future).status_code == 200
    assert client.get(API + '/public/announcement/').json()['announcement'] is None
    assert announcement_edit(client, start='', status='停用').status_code == 200
    assert client.get(API + '/public/announcement/').json()['announcement'] is None
    register(client)
    assert announcement_edit(client, status='启用').status_code == 403


def test_inline_code_import_bundle_delivery_and_public_privacy(client):
    login(client)
    reward = create(client, 'rewards', {'name':'双码体验包', 'brand':'测试品牌', 'cost':10, 'dailyLimit':5, 'perUserLimit':2, 'deliveryMode':'自动发码', 'codesPerRedemption':2, 'codes':'bundle-A', 'status':'启用', 'redemptionUrl':'https://provider.example/redeem', 'instructions':'分别使用两枚兑换码。'})
    assert reward['stock'] == 0 and reward['availableCodes'] == 1
    assert 'bundle-A' not in json.dumps(reward)
    batch = create(client, 'reward-codes', {'name':'追加批次', 'rewardId':reward['id'], 'codes':'bundle-B\nbundle-C\nbundle-D\nbundle-E'})
    listing = client.get(API + '/public/catalog/').json()['rewards']
    public = next(r for r in listing if r['id'] == reward['id'])
    assert public['stock'] == 2 and public['codesPerRedemption'] == 2
    assert 'redemptionUrl' not in public and 'instructions' not in public and 'bundle-' not in json.dumps(public)
    member = register(client)
    with SessionLocal() as db:
        db.get(Wallet, member['id']).balance = 100
        db.commit()
    for expected_balance in [90, 80]:
        response = client.post(API + '/member/points/redeem/' + reward['id'] + '/')
        assert response.status_code == 200, response.text
        assert client.get(API + '/member/points/').json()['balance'] == expected_balance
    points = client.get(API + '/member/points/').json()
    delivered = [item for r in points['redemptions'] for item in r['codes']]
    assert [r['codeCount'] for r in points['redemptions']] == [2, 2]
    assert {c['value'] for c in delivered} == {'bundle-A','bundle-B','bundle-C','bundle-D'}
    assert all(r['redemptionUrl'] == 'https://provider.example/redeem' for r in points['redemptions'])
    assert client.post(API + '/member/points/redeem/' + reward['id'] + '/').status_code == 409
    with SessionLocal() as db:
        for r in db.scalars(select(Record).where(Record.module == 'redemptions')):
            assert 'bundle-' not in json.dumps(r.data)
            assert 'bundle-' not in db.get(Credential, r.id).encrypted_secret
        assert db.get(Record, reward['id']).data['stock'] == 0
    another = register(client, email='bundle-other@example.com')
    assert client.get(API + '/member/points/').json()['redemptions'] == []
    login(client)
    result = client.patch(API + '/admin/records/rewards/' + reward['id'] + '/', json={'values':{'name':'不应保存', 'codes':'bundle-E'}})
    assert result.status_code == 409
    detail = client.get(API + '/admin/records/rewards/' + reward['id'] + '/').json()
    assert detail['name'] == '双码体验包' and detail['availableCodes'] == 1


def test_insufficient_points_and_expired_codes_roll_back_entire_bundle(client):
    login(client)
    reward = create(client, 'rewards', {'name':'完整双码包', 'cost':10, 'deliveryMode':'自动发码', 'codesPerRedemption':2, 'status':'启用', 'codes':'rollback-A\nrollback-B'})
    member = register(client)
    with SessionLocal() as db:
        db.get(Wallet, member['id']).balance = 5
        db.commit()
    assert client.post(API + '/member/points/redeem/' + reward['id'] + '/').status_code == 409
    with SessionLocal() as db:
        assert not db.scalar(select(Record.id).where(Record.module == 'redemptions', Record.owner_id == member['id']))
        assert db.get(Wallet, member['id']).balance == 5
        batch = db.scalar(select(Record).where(Record.module == 'reward-codes'))
        assert batch.data['available'] == 2
        batch.data = {**batch.data, 'expires':'2000-01-01'}
        db.get(Wallet, member['id']).balance = 100
        db.commit()
    assert client.post(API + '/member/points/redeem/' + reward['id'] + '/').status_code == 409
    assert client.get(API + '/member/points/').json()['balance'] == 100


def test_manual_unlimited_total_limit_cancel_and_deadline(client):
    login(client)
    reward = create(client, 'rewards', {'name':'人工体验资格', 'cost':5, 'stockMode':'不限量', 'stock':0, 'perUserLimit':1, 'status':'启用'})
    user = register(client)
    with SessionLocal() as db:
        db.get(Wallet, user['id']).balance=100
        db.commit()
    url = API + '/member/points/redeem/' + reward['id'] + '/'
    response = client.post(url)
    assert response.status_code == 200
    assert client.post(url).status_code == 409
    login(client)
    cancelled = client.patch(API + '/admin/records/redemptions/' + response.json()['id'] + '/', json={'values':{'status':'已取消','fulfillment':'取消并退还'}})
    assert cancelled.status_code == 200, cancelled.text
    login(client, email='member@example.com')
    assert client.post(url).status_code == 200
    with SessionLocal() as db:
        record=db.get(Record,reward['id'])
        assert record.data['stock']==0
        record.data={**record.data, 'end':'2000-01-01'}
        db.commit()
    assert client.post(url).status_code == 409


def test_concurrent_bundle_claims_never_split_or_double_charge(client):
    login(client)
    reward=create(client, 'rewards', {'name':'仅一份双码包', 'cost':10, 'codesPerRedemption':2, 'deliveryMode':'自动发码','codes':'race-A\nrace-B\nrace-C', 'status':'启用'})
    user=register(client)
    with SessionLocal() as db:
        db.get(Wallet,user['id']).balance=100
        db.commit()
        actor=db.get(User,user['id'])
    def claim():
        with SessionLocal() as db:
            try: redeem(reward['id'], actor, db); return 200
            except HTTPException as exc: return exc.status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(lambda _: claim(), range(2)))
    assert sorted(results)==[200,409]
    with SessionLocal() as db:
        assert db.get(Wallet,user['id']).balance==90
        assert len(list(db.scalars(select(Record).where(Record.module=='redemptions',Record.owner_id==user['id']))))==1
        batch=db.scalar(select(Record).where(Record.module=='reward-codes'))
        assert batch.data['available']==1 and batch.data['delivered']==2


def test_bundle_size_change_recounts_stock_and_legacy_redemption_still_reads(client):
    from app.security import encrypt
    login(client)
    reward=create(client,'rewards',{'name':'调整份数','cost':10,'deliveryMode':'自动发码','codes':'count-A\ncount-B\ncount-C\ncount-D\ncount-E','status':'启用'})
    assert reward['stock']==5
    response=client.patch(API+'/admin/records/rewards/'+reward['id']+'/',json={'values':{'codesPerRedemption':3}})
    assert response.status_code==200 and response.json()['stock']==1
    user=register(client)
    with SessionLocal() as db:
        old=Record(id='legacy-single-code',module='redemptions',name='旧版单码',owner_id=user['id'],status='已发放',data={'deliveryMode':'自动发码'})
        db.add(old);db.flush()
        db.add(Credential(id=old.id,encrypted_secret=encrypt('legacy-code'),fingerprint='历史凭证'))
        db.commit()
    delivered=client.get(API+'/member/points/').json()['redemptions'][0]
    assert delivered['fulfillment']=='legacy-code' and delivered['codes'][0]['value']=='legacy-code'
