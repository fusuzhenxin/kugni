import re
import smtplib
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.config import settings
from app.db import SessionLocal
from app.main import app
from app.models import Ledger, Record, User, Wallet, now
from app.notifications import mail_tick, notify
from .conftest import login, register, MAILBOX

API = '/api/v1'


@pytest.fixture
def mails(monkeypatch):
    messages = []
    def capture(email, subject, body): messages.append((email, subject, body))
    monkeypatch.setattr('app.email_change.send_mail', capture)
    monkeypatch.setattr('app.mailer.send_mail', capture)
    monkeypatch.setattr('app.notifications.send_mail', capture)
    return messages


def change_code(client, mails, email='changed@example.com'):
    response = client.post(API + '/auth/email-change/code/', json={'email':email,'current':'KugniTest!2026'})
    assert response.status_code == 200, response.text
    return re.search(r'验证码：(\d{6})', mails[-1][2])[1]


def test_email_change_bound_verified_one_use_and_revokes_old_recovery(client, mails):
    user = register(client)
    with TestClient(app) as other:
        login(other, user['email'])
        code = change_code(client, mails)
        with SessionLocal() as db:
            challenge = db.scalar(select(Record).where(Record.module == 'email-changes'))
            assert code not in str(challenge.data)
            reset = Record(module='password-reset',name='old reset',owner_id=user['id'],status='pending',data={})
            db.add(reset); db.commit(); reset_id=reset.id
        payload={'email':'changed@example.com','current':'KugniTest!2026','code':code}
        assert client.post(API + '/auth/email-change/confirm/', json={**payload,'email':'other@example.com'}).status_code == 400
        assert client.post(API + '/auth/email-change/confirm/', json=payload).status_code == 200
        current = client.get(API + '/auth/session/').json()['user']
        assert current['email'] == payload['email'] and current['profile']['emailVerified']
        assert other.get(API + '/auth/session/').json()['user'] is None
        with SessionLocal() as db:
            assert db.get(Record,reset_id).status == 'used'
            queued = db.scalar(select(Record).where(Record.module == 'mail-outbox'))
            assert queued.data['recipient'] == user['email'] and queued.data['category'] == 'security'
        assert client.post(API + '/auth/email-change/confirm/', json=payload).status_code != 200
    assert client.post(API + '/auth/login/',json={'email':user['email'],'password':'KugniTest!2026'}).status_code == 401
    login(client,'changed@example.com')


@pytest.mark.parametrize('invalid', ['attempts','expired','password-changed'])
def test_email_change_attempt_limit_expiration_and_password_binding(client,mails,invalid):
    user=register(client); code=change_code(client,mails)
    payload={'email':'changed@example.com','current':'KugniTest!2026','code':code}
    if invalid == 'attempts':
        wrong=f'{(int(code)+1)%1000000:06d}'
        for _ in range(5): assert client.post(API+'/auth/email-change/confirm/',json={**payload,'code':wrong}).status_code == 400
    elif invalid == 'expired':
        with SessionLocal() as db:
            challenge=db.scalar(select(Record).where(Record.module=='email-changes'))
            challenge.data={**challenge.data,'expires':(now()-timedelta(minutes=1)).isoformat()};db.commit()
    else:
        assert client.post(API+'/auth/password/',json={'current':payload['current'],'password':'ChangedPassword!2026'}).status_code == 200
        payload['current']='ChangedPassword!2026'
    assert client.post(API+'/auth/email-change/confirm/',json=payload).status_code == 400
    assert client.get(API+'/auth/session/').json()['user']['email']==user['email']


def test_email_change_cannot_reuse_registration_code_or_another_users_challenge(client,mails):
    first=register(client)
    code=change_code(client,mails)
    second=register(client,email='second@example.com')
    assert client.post(API+'/auth/email-change/confirm/',json={'email':'changed@example.com','current':'KugniTest!2026','code':code}).status_code==400
    assert client.post(API+'/auth/email-change/code/',json={'email':first['email'],'current':'wrong'}).status_code==400
    assert client.post(API+'/auth/email-change/code/',json={'email':first['email'],'current':'KugniTest!2026'}).status_code==409
    assert client.post(API+'/auth/email-code/',json={'email':'unused@example.com'}).status_code==200
    assert client.post(API+'/auth/email-change/confirm/',json={'email':'unused@example.com','current':'KugniTest!2026','code':MAILBOX['unused@example.com']}).status_code==400


def test_reset_sends_correct_confirmation_link_and_never_persists_failed_send(client,mails,monkeypatch):
    user=register(client)
    monkeypatch.setattr(settings(),'smtp_host','smtp.fixture')
    monkeypatch.setattr(settings(),'smtp_from','fixture@example.com')
    assert client.post(API+'/auth/password-reset/request/',json={'email':user['email']}).status_code==200
    assert '/auth/password-reset/confirm/?token=' in mails[-1][2]
    token=mails[-1][2].split('token=')[1].split()[0]
    assert client.post(API+'/auth/password-reset/confirm/',json={'token':token,'password':'ResetPassword!2026'}).status_code==200
    assert client.post(API+'/auth/password-reset/confirm/',json={'token':token,'password':'ResetPassword!2026'}).status_code==400
    login(client,user['email'],'ResetPassword!2026')
    def failed(*args): raise HTTPException(503,'fixture mail failure')
    monkeypatch.setattr('app.mailer.send_mail',failed)
    assert client.post(API+'/auth/password-reset/request/',json={'email':user['email']}).status_code==503
    with SessionLocal() as db: assert not db.scalar(select(Record).where(Record.module=='password-reset',Record.status=='pending'))


@pytest.mark.parametrize('port',[465,587])
def test_smtp_transport_tls_auth_and_sanitized_failures(monkeypatch,port):
    from app.mailer import send_mail
    cfg=settings()
    for key,value in {'smtp_host':'smtp.fixture','smtp_port':port,'smtp_from':'fixture@example.com','smtp_user':'fixture','smtp_password':'fixture-secret'}.items():monkeypatch.setattr(cfg,key,value)
    calls=[]
    class Server:
        def __init__(self,*args,**kwargs):calls.append(('connect',kwargs.get('context') is not None))
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def starttls(self,**kwargs):calls.append(('tls',True))
        def login(self,user,password):calls.append(('auth',user=='fixture' and password=='fixture-secret'))
        def send_message(self,message):calls.append(('sent',message['To']=='recipient@example.com'))
    monkeypatch.setattr('app.mailer.smtplib.SMTP_SSL',Server)
    monkeypatch.setattr('app.mailer.smtplib.SMTP',Server)
    send_mail('recipient@example.com','test','test body')
    assert ('auth',True) in calls and ('sent',True) in calls
    assert ('tls',True) in calls if port==587 else ('connect',True) in calls
    def fail(*args,**kwargs):raise smtplib.SMTPAuthenticationError(535,b'fixture-secret must never escape')
    monkeypatch.setattr(Server,'login',fail)
    with pytest.raises(HTTPException) as exc:send_mail('recipient@example.com','test','test')
    assert exc.value.status_code==503 and 'fixture-secret' not in str(exc.value.detail)


def test_admin_rules_drive_tasks_and_invitation_credit_once(client,mails):
    login(client)
    rules=client.get(API+'/admin/records/points-rules/').json()['items']
    checkin=next(r for r in rules if r['slug']=='checkin')
    invite=next(r for r in rules if r['slug']=='invite')
    for row,points in [(checkin,11),(invite,77)]:
        response=client.patch(API+'/admin/records/points-rules/'+row['id']+'/',json={'values':{'points':points}})
        assert response.status_code==200, response.text
    assert client.patch(API+'/admin/records/points-rules/'+checkin['id']+'/',json={'values':{'points':-1}}).status_code==422
    inviter=register(client)
    assert next(t for t in client.get(API+'/member/points/').json()['tasks'] if t['id']=='checkin')['points']==11
    assert client.post(API+'/member/points/claim/checkin/').json()['balance']==11
    invited=register(client,email='invited@example.com',invite=inviter['id'])
    login(client)
    for _ in range(2):assert client.patch(API+'/admin/records/users/'+invited['id']+'/',json={'values':{'verified':'已核验'}}).status_code==200
    with SessionLocal() as db:
        assert db.get(Wallet,inviter['id']).balance==88
        assert len(list(db.scalars(select(Record).where(Record.module=='mail-outbox'))))==1
    login(client,inviter['email'])
    invitations=client.get(API+'/member/invitations/').json()
    assert invitations['rewardPoints']==77 and invitations['earned']==77 and invitations['items'][0]['points']==77
    login(client)
    assert client.patch(API+'/admin/records/points-rules/'+checkin['id']+'/',json={'values':{'status':'停用'}}).status_code==200
    register(client,email='disabled@example.com')
    assert client.post(API+'/member/points/claim/checkin/').status_code==409
    assert all(t['id']!='checkin' for t in client.get(API+'/public/catalog/').json()['pointRules'])


def test_beijing_day_rollup_uses_all_ledger_entries_and_server_task_status(client,monkeypatch):
    user=register(client)
    monkeypatch.setattr('app.member.today',lambda:'2026-11-27')
    with SessionLocal() as db:
        for i,event in enumerate(['checkin','daily-check','browse-benefits']):
            db.add(Ledger(user_id=user['id'],event_key=event+':2026-11-27',title=event,amount=[5,3,2][i],balance_after=10,created_at=datetime(2026,11,26,17,30)))
        for i in range(301):db.add(Ledger(user_id=user['id'],event_key='zero-'+str(i),title='fixture',amount=0,balance_after=10,created_at=datetime(2026,11,27,3)))
        db.commit()
    result=client.get(API+'/member/points/').json()
    assert len(result['records'])==300
    assert result['summary']['todayEarned']==10 and result['summary']['dailyCompleted']==3 and result['summary']['dailyTotal']==3


def test_notices_private_readable_and_mail_retry_respects_latest_preferences(client,mails,monkeypatch):
    user=register(client)
    with SessionLocal() as db:
        notify(db,user['id'],'fixture-event','审核结果','审核已通过')
        notify(db,user['id'],'fixture-event','审核结果','审核已通过')
        db.commit()
    notices=client.get(API+'/member/notifications/').json()
    assert len(notices['items'])==notices['unread']==1
    def failed(*args):raise HTTPException(503,'fixture failure')
    monkeypatch.setattr('app.notifications.send_mail',failed)
    assert mail_tick()
    with SessionLocal() as db:
        row=db.scalar(select(Record).where(Record.module=='mail-outbox'))
        assert row.status=='重试中' and row.data['attempts']==1
        row.data={**row.data,'nextAttempt':(now()-timedelta(minutes=1)).isoformat()};db.commit()
    monkeypatch.setattr('app.notifications.send_mail',lambda *args:mails.append(args))
    assert mail_tick() and len(mails)==1
    assert client.post(API+'/member/notifications/all/read/').status_code==200
    assert client.get(API+'/member/notifications/').json()['unread']==0
    register(client,email='outsider@example.com')
    assert client.post(API+'/member/notifications/'+notices['items'][0]['id']+'/read/').status_code==404
    with SessionLocal() as db:
        notify(db,user['id'],'second-event','审核结果2','待发送')
        record=db.get(User,user['id']);record.profile={**record.profile,'notifications':{'review':False,'benefits':False}};db.commit()
    assert mail_tick() and len(mails)==1
    with SessionLocal() as db:assert db.scalar(select(Record).where(Record.module=='mail-outbox',Record.status=='已跳过'))


def test_benefit_updates_only_reach_opted_in_existing_users(client,mails):
    opted=register(client)
    assert client.patch(API+'/auth/profile/',json={'name':'福利订阅者','notifications':{'benefits':True,'review':True}}).status_code==200
    register(client,email='not-opted@example.com')
    login(client)
    station=client.get(API+'/admin/records/stations/').json()['items'][0]
    assert client.patch(API+'/admin/records/stations/'+station['id']+'/',json={'values':{'promo':'会员完成链路的测试福利'}}).status_code==200
    assert mail_tick()  # Expand the durable broadcast.
    assert mail_tick()  # Deliver the opted-in user's message.
    assert len(mails)==1 and mails[0][0]==opted['email']
    with SessionLocal() as db:
        rows=list(db.scalars(select(Record).where(Record.module=='messages')))
        assert len(rows)==1 and rows[0].owner_id==opted['id']


def test_future_and_expired_activity_notifications_and_mail_admin_rbac(client,mails):
    from app.notifications import queue_broadcast
    user=register(client)
    with SessionLocal() as db:
        member=db.get(User,user['id']);member.profile={**member.profile,'notifications':{'benefits':True}}
        queue_broadcast(db,'future','Future','<p>Future body</p>','/benefits/',start='2099-01-01')
        queue_broadcast(db,'expired','Expired','Old body','/benefits/',end='2000-01-01')
        db.commit()
    assert mail_tick() and not mail_tick() and not mails
    with SessionLocal() as db:
        assert db.scalar(select(Record).where(Record.module=='notification-broadcasts',Record.status=='已过期'))
    login(client,'local-reviewer@kugni.com')
    assert client.get(API+'/admin/records/mail-deliveries/').status_code==403
    assert client.get(API+'/admin/records/points-rules/').status_code==403


def test_mail_attempts_stop_and_admin_can_retry_without_duplicate_notice(client,mails,monkeypatch):
    user=register(client)
    with SessionLocal() as db:notify(db,user['id'],'retry-event','Result','Body');db.commit()
    def fail(*args):raise HTTPException(503,'fixture failure')
    monkeypatch.setattr('app.notifications.send_mail',fail)
    for _ in range(5):
        with SessionLocal() as db:
            row=db.scalar(select(Record).where(Record.module=='mail-outbox'));row.data={**row.data,'nextAttempt':'2000-01-01T00:00:00'};db.commit();rid=row.id
        assert mail_tick()
    assert not mail_tick()
    login(client)
    assert client.post(API+'/admin/records/mail-deliveries/'+rid+'/actions/retry/',json={}).status_code==200
    monkeypatch.setattr('app.notifications.send_mail',lambda *args:mails.append(args))
    assert mail_tick() and len(mails)==1
    with SessionLocal() as db:
        assert db.get(Record,rid).status=='已发送'
        assert len(list(db.scalars(select(Record).where(Record.module=='messages'))))==1
