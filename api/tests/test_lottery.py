import hashlib
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.lottery import lottery_tick
from app.models import Ledger, Record, Wallet, now
from .conftest import login

BASE = '/api/v1/admin/records/lottery-rounds/'


def round_values(mode='正式活动'):
    stamp = now().replace(tzinfo=UTC)
    return dict(name='测试轮次', description='test', mode=mode, prizeName='试用权益', prizeValue='$100',
                prizeCount=2, cost=20, perUserLimit=3, status='已发布',
                startsAt=(stamp-timedelta(hours=1)).isoformat(), closesAt=(stamp+timedelta(hours=1)).isoformat(),
                drawAt=(stamp+timedelta(hours=2)).isoformat(), publishAt=(stamp+timedelta(hours=3)).isoformat())


def create(client, values=None):
    result = client.post(BASE, json={'values': values or round_values()})
    assert result.status_code == 201, result.text
    return result.json()['id']


def enter(client, identity, request='request-0001', quantity=1):
    return client.post('/api/v1/member/lottery/'+identity+'/enter/', json={'requestId': request, 'quantity': quantity})


def balance(value=None):
    with SessionLocal() as db:
        row = db.get(Wallet, 'admin-root')
        if value is not None: row.balance = value; db.commit()
        return row.balance


def test_three_admin_areas_are_isolated_and_support_category_filter(client):
    login(client)
    for identity, kind, category in [('offer-a', 'deals', '免费 API'), ('offer-b', 'deals', '新人福利'), ('code-a', 'redeem-codes', '免费 API')]:
        with SessionLocal() as db:
            db.add(Record(id=identity, module='free-resources', name=identity, status='已发布', data={'resourceKind':kind, 'resourceCategory':category, 'url':'https://example.com', 'code':'PUBLIC'})); db.commit()
    response = client.get('/api/v1/admin/records/free-resources/?resource_category=免费 API').json()
    assert [r['id'] for r in response['items']] == ['offer-a']
    assert client.get('/api/v1/admin/records/free-codes/').json()['total'] == 1
    assert client.get('/api/v1/admin/records/free-resources/code-a/').status_code == 404
    assert client.get('/api/v1/admin/records/free-codes/offer-a/').status_code == 404
    assert client.patch('/api/v1/admin/records/free-resources/offer-a/', json={'values': {'resourceKind':'redeem-codes'}}).status_code == 422
    assert client.get(BASE).json()['total'] == 0
    login(client, 'local-reviewer@kugni.com')
    assert client.post(BASE, json={'values':round_values()}).status_code == 403


def test_demo_entry_is_persisted_idempotent_free_and_limited(client):
    login(client)
    identity = create(client, round_values('演示活动'))
    assert enter(client, identity, quantity=2).json()['tickets'] == [1,2]
    assert enter(client, identity, quantity=2).json()['duplicate'] is True
    assert enter(client, identity, quantity=1).status_code == 409
    assert enter(client, identity, request='request-0002', quantity=2).status_code == 409
    assert enter(client, identity, request='request-0003').status_code == 200
    assert balance() == 0
    public = client.get('/api/v1/public/lottery/').json()['current']
    assert public['totalTickets'] == 3 and public['participantCount'] == 1
    assert '_seed' not in public and 'seed' not in public
    mine = client.get('/api/v1/member/lottery/').json()
    assert len(mine['entries']) == 2
    assert client.post(BASE+identity+'/actions/draw/', json={}).status_code == 200
    assert client.get('/api/v1/public/lottery/').json()['current']['phase'] == '已开奖'


def test_points_are_atomic_rules_lock_and_cancel_refunds_once(client):
    login(client); balance(50)
    identity = create(client)
    assert enter(client, identity, quantity=2).status_code == 200
    assert balance() == 10
    assert enter(client, identity, request='request-0002').status_code == 409
    assert balance() == 10
    assert client.patch(BASE+identity+'/', json={'values':{'cost':1}}).status_code == 409
    assert client.post(BASE+identity+'/actions/delete/', json={}).status_code == 409
    assert client.post(BASE+identity+'/actions/draw/', json={}).status_code == 409
    assert client.post(BASE+identity+'/actions/cancel/', json={}).status_code == 200
    assert balance() == 50
    assert client.post(BASE+identity+'/actions/cancel/', json={}).status_code == 409
    with SessionLocal() as db:
        rows=list(db.scalars(select(Ledger)))
        assert sorted(r.amount for r in rows) == [-40,40]


def test_scheduled_draw_is_verifiable_and_codes_are_private_until_publication(client, monkeypatch):
    login(client); balance(100)
    values = round_values(); values['prizeCodes']='PRIVATE-PRIZE-ONE\nPRIVATE-PRIZE-TWO'
    identity = create(client,values)
    admin = client.get(BASE+identity+'/').text
    assert 'PRIVATE-PRIZE' not in admin and '_seed' not in admin
    assert enter(client,identity,quantity=3).status_code == 200
    later = now()+timedelta(hours=2,minutes=1)
    monkeypatch.setattr('app.lottery.now',lambda:later)
    assert lottery_tick() is True
    assert lottery_tick() is False
    assert 'PRIVATE-PRIZE' not in client.get('/api/v1/public/lottery/').text
    assert 'PRIVATE-PRIZE' not in client.get('/api/v1/member/lottery/').text
    assert client.get('/api/v1/public/lottery/'+identity+'/proof/').status_code == 404
    later += timedelta(hours=1)
    proof=client.get('/api/v1/public/lottery/'+identity+'/proof/').json()
    assert hashlib.sha256(proof['seed'].encode()).hexdigest() == proof['seedCommitment']
    pool=sorted(proof['entries'],key=lambda r:r['ticket'])
    digest=hashlib.sha256('\n'.join(f'{r["ticket"]}:{r["participant"]}' for r in pool).encode()).hexdigest()
    assert digest == proof['entryDigest']
    selected=sorted(pool,key=lambda r:hashlib.sha256(f'{proof["seed"]}:{digest}:{r["ticket"]}'.encode()).digest())[:2]
    assert [r['ticket'] for r in proof['winners']] == [r['ticket'] for r in selected]
    assert len({r['ticket'] for r in proof['winners']}) == 2
    assert 'PRIVATE-PRIZE' not in client.get('/api/v1/public/lottery/').text
    assert 'PRIVATE-PRIZE-ONE' in client.get('/api/v1/member/lottery/').text
    login(client,'local-reviewer@kugni.com')
    assert 'PRIVATE-PRIZE' not in client.get('/api/v1/member/lottery/').text
    with SessionLocal() as db:
        assert 'PRIVATE-PRIZE' not in str(db.get(Record,identity).data)


def test_concurrent_last_entry_cannot_exceed_limit(client):
    login(client)
    values=round_values('演示活动'); values['perUserLimit']=1
    identity=create(client,values)
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses=list(pool.map(lambda request: enter(client,identity,request),['concurrent-01','concurrent-02']))
    assert sorted(r.status_code for r in responses) == [200,409]
    assert client.get('/api/v1/public/lottery/').json()['current']['totalTickets'] == 1
