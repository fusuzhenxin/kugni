"""Member account checks use disposable users, storage and database only."""
import io

from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select

from app.db import SessionLocal
from app.main import app
from app.models import Execution, Record, Report
from .conftest import login, register

API = '/api/v1'


def avatar(client):
    content = io.BytesIO()
    Image.new('RGB', (12, 12), '#315bd6').save(content, format='PNG')
    response = client.post(API + '/uploads/', files={'file':('avatar.png', content.getvalue(), 'image/png')})
    assert response.status_code == 201, response.text
    return response.json()['url']


def test_profile_avatar_preferences_persist_and_email_is_not_changed(client):
    user = register(client)
    uploaded = avatar(client)
    values = {'name':'账户测试昵称','bio':'可持久保存的个人简介','avatar':uploaded,
              'notifications':{'review':False,'benefits':True}, 'email':'not-supported@example.com'}
    response = client.patch(API + '/auth/profile/', json=values)
    assert response.status_code == 200, response.text
    saved = client.get(API + '/auth/session/').json()['user']
    assert saved['name'] == values['name'] and saved['email'] == user['email']
    assert saved['profile']['bio'] == values['bio'] and saved['profile']['avatar'] == uploaded
    assert saved['profile']['notifications'] == values['notifications']
    assert client.get(uploaded).status_code == 200
    assert client.post(API + '/uploads/', files={'file':('fake.png',b'not an image','image/png')}).status_code == 422


def test_password_checks_current_value_and_revokes_other_sessions(client):
    user = register(client)
    with TestClient(app) as other:
        login(other, user['email'])
        assert client.post(API + '/auth/password/', json={'current':'wrong','password':'ChangedPassword!2026'}).status_code == 400
        assert client.post(API + '/auth/password/', json={'current':'KugniTest!2026','password':'short'}).status_code == 422
        response = client.post(API + '/auth/password/', json={'current':'KugniTest!2026','password':'ChangedPassword!2026'})
        assert response.status_code == 200, response.text
        assert client.get(API + '/auth/session/').json()['user']['id'] == user['id']
        assert other.get(API + '/auth/session/').json()['user'] is None
    assert client.post(API + '/auth/login/', json={'email':user['email'],'password':'KugniTest!2026'}).status_code == 401
    login(client, user['email'], 'ChangedPassword!2026')


def test_member_tasks_require_evidence_and_credit_only_once(client):
    user = register(client)
    for task in ['daily-check','first-check','browse-benefits','profile','first-saved']:
        assert client.post(API + '/member/points/claim/' + task + '/').status_code == 409
    uploaded = avatar(client)
    assert client.patch(API + '/auth/profile/', json={'name':'资料完整用户','bio':'已填写简介','avatar':uploaded}).status_code == 200
    assert client.post(API + '/member/evidence/benefits/').status_code == 200
    with SessionLocal() as db:
        station_id = db.scalar(select(Record.id).where(Record.module == 'stations',Record.status == '已收录'))
        job = Execution(name='isolated successful report fixture',owner_id=user['id'],targets=[],settings={},status='completed')
        db.add(job); db.flush()
        db.add(Report(execution_id=job.id,owner_id=user['id'],model='fixture',test_type='基础可用性',evidence={'success':True}))
        db.commit()
    assert client.put(API + '/member/favorites/' + station_id + '/').status_code == 200
    tasks = ['profile','first-saved','first-check','daily-check','browse-benefits','checkin']
    for task in tasks:
        assert client.post(API + '/member/points/claim/' + task + '/').status_code == 200
        assert client.post(API + '/member/points/claim/' + task + '/').status_code == 409
    result = client.get(API + '/member/points/').json()
    assert result['balance'] == 23 and len(result['records']) == 6
    assert all(t['status'] == 'done' for t in result['tasks'] if t['id'] in tasks)
