import importlib.util
import json
from datetime import timedelta, timezone
from pathlib import Path

import httpx
import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Record, now
from app.station_source_auth import ConsoleSession, load_auth
from app.station_sources import announcements
from app.station_public_adapters import aura_channels, public_notices


def console(adapter, handler, session=None):
    row = Record(data={'baseUrl': 'https://example.com', 'adapter': adapter})
    return ConsoleSession(row, {'account': 'user@example.com', 'password': 'private-password', 'session': session or {}}, transport=httpx.MockTransport(handler))


def test_newapi_cookie_and_user_header_reused_and_200_expiry_recovers_once():
    calls, logins = [], []
    def request(req):
        calls.append(req.url.path)
        if req.url.path == '/api/user/login':
            logins.append(json.loads(req.content))
            return httpx.Response(200, json={'success': True, 'data': {'id': 42}}, headers={'Set-Cookie': 'session=private-cookie; Path=/; HttpOnly'})
        if req.headers.get('cookie') == 'session=expired':
            return httpx.Response(200, json={'success': False, 'message': '无权进行此操作，未登录或登录已过期'})
        assert req.headers['New-Api-User'] == '42'
        assert req.headers['cookie'] == 'session=private-cookie'
        return httpx.Response(200, json={'success': True, 'data': {'id': 42}})
    remote = console('New API', request, {'userId': 42, 'cookies': [{'name': 'session', 'value': 'expired', 'path': '/'}]})
    remote.get('/api/user/self'); remote.get('/api/user/self')
    assert len(logins) == 1 and logins[0] == {'username': 'user@example.com', 'password': 'private-password'}
    assert '/api/auth/refresh' not in calls


@pytest.mark.parametrize('message', ['用户名或密码错误 private-password', '需要验证码 private-password'])
def test_newapi_200_login_rejection_blocks_retries_without_leaking(message):
    calls = []
    def request(req):
        calls.append(req.url.path)
        return httpx.Response(200, json={'success': False, 'message': message})
    remote = console('New API', request)
    for _ in range(2):
        with pytest.raises(HTTPException) as error: remote.get('/api/user/self')
        assert 'private-password' not in str(error.value.detail)
    assert calls == ['/api/user/login'] and remote.auth['blocked']


def test_newapi_token_rotation_keeps_identity_when_refresh_omits_user():
    calls = []
    def request(req):
        calls.append(req.url.path)
        if req.url.path == '/api/user/auth/refresh':
            assert req.headers['X-Auth-Session'] == 'old-sid'
            return httpx.Response(200, json={'success': True, 'data': {'access_token': 'rotated-token', 'session': {'sid': 'new-sid'}}},
                                  headers={'Set-Cookie': 'refresh=rotated-cookie; Path=/'})
        if req.headers.get('authorization') == 'Bearer old-token': return httpx.Response(401, json={})
        assert req.headers['New-Api-User'] == '42' and req.headers['X-Auth-Session'] == 'new-sid'
        return httpx.Response(200, json={'success': True, 'data': {'id': 42}})
    remote = console('New API', request, {'accessToken': 'old-token', 'sessionId': 'old-sid', 'userId': 42})
    assert remote.get('/api/user/self')['id'] == 42
    assert calls == ['/api/user/self', '/api/user/auth/refresh', '/api/user/self']
    assert remote.session['cookies'][0]['value'] == 'rotated-cookie'


def test_openox_bearer_and_aura_csrf_sessions_use_their_actual_protocol():
    for adapter, login, data, headers in [
        ('OpenOx', '/api/auth/login', {'token': 'private-token'}, {'authorization': 'Bearer private-token'}),
        ('AuraLink', '/customer-api/login', {'csrf': 'private-csrf'}, {'x-csrf-token': 'private-csrf', 'cookie': 'sid=private-cookie'}),
    ]:
        calls = []
        def request(req):
            calls.append(req.url.path)
            if req.url.path == login:
                return httpx.Response(200, json={'data': data} if adapter == 'OpenOx' else data, headers={'Set-Cookie': 'sid=private-cookie; Path=/'})
            for key, value in headers.items(): assert req.headers[key] == value
            return httpx.Response(200, json={'data': []})
        remote = console(adapter, request)
        remote.get('/api/announcements'); remote.get('/api/announcements')
        assert calls.count(login) == 1


def test_yomi_challenge_never_sends_password_or_attempts_to_solve_it():
    calls = []
    def request(req):
        calls.append((req.method, req.url.path))
        return httpx.Response(200, json={'success': True, 'data': {'turnstile_check': True}})
    remote = console('Yomi API', request)
    with pytest.raises(HTTPException): remote.get('/api/notice')
    assert calls == [('GET', '/api/status')] and remote.auth['blocked']


def test_versioned_public_notice_and_aura_real_history_without_invented_metrics():
    current = now().replace(tzinfo=timezone.utc)
    class Source:
        def get(self, url):
            if url.endswith('/api/notice'): return {'success': True, 'data': {'title': '新版公告', 'content': '<p>正文</p>', 'updated_at': current.isoformat()}}
            if url.endswith('/api/status'): return {'success': True, 'data': {'announcements': []}}
            if url.endswith('/updates'): return {'updates': [{'id': 'one', 'title': '维护', 'body': '正文', 'published': 1}, {'id': 'two', 'body': '不公开', 'published': 0}]}
            return {'sample_interval_seconds': 60, 'components': [{'id': 'gateway', 'title': '转发网关', 'state': 'ok',
                     'checked_at': current.timestamp(), 'history': [{'checked_at': (current - timedelta(minutes=1)).timestamp(), 'state': 'ok'},
                     {'checked_at': (current - timedelta(minutes=2)).timestamp(), 'state': 'unknown'}]}]}
    source = Source()
    rows, errors = announcements(source, 'https://example.com')
    assert not errors and rows[0]['name'] == '新版公告' and rows[0]['body'] == '正文'
    cfg = {'sourceBaseUrl': 'https://example.com', 'sourceAdapter': 'AuraLink 公告', 'statusAdapter': 'AuraLink 服务监控'}
    assert len(public_notices(source, cfg)[0]) == 1
    channel = aura_channels(source, cfg)['channels'][0]
    assert channel['status'] == '正常' and len(channel['history']) == 2
    assert channel['history'][1]['status'] == '未知' and 'uptime24h' not in channel
    assert '不代表模型请求成功率' in channel['note']


def test_enrollment_is_idempotent_and_preserves_operator_fields_sessions_and_referrals(tmp_path):
    spec = importlib.util.spec_from_file_location('enrollment', Path(__file__).resolve().parents[2] / 'scripts/enroll-stations.py')
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    (tmp_path / 'logo.webp').write_bytes(b'previously-validated-image')
    manifest = [{'slug': 'enroll-fixture', 'name': '演示', 'englishName': 'Example', 'domain': 'https://example.com',
                 'registerUrl': 'https://example.com/register?aff=preserve&utm_source=owner', 'sourceConsole': 'https://example.com',
                 'loginAdapter': 'Sub2API', 'logo': '/uploads/logo.webp', 'sourceDate': '2026-12-01',
                 'summary': '中文简介', 'englishSummary': 'English summary.', 'referenceUrl': 'https://example.com'}]
    credentials = {'account': 'fixture@example.com', 'password': 'private-enroll-password'}
    first = module.enroll(manifest, credentials, tmp_path)[0]
    with SessionLocal() as db:
        row = db.get(Record, 'station-enroll-fixture'); row.data = {**row.data, 'summary': '人工修改'}
        account = db.get(Record, first['accountId']); auth = load_auth(db, account); auth['session'] = {'accessToken': 'preserved-token'}
        from app.station_source_auth import save_auth
        save_auth(db, account, auth); db.commit()
    second = module.enroll(manifest, {'account': 'other', 'password': 'other'}, tmp_path)[0]
    assert not second['created'] and second['accountId'] == first['accountId'] and second['taskId'] == first['taskId']
    with SessionLocal() as db:
        station = db.get(Record, 'station-enroll-fixture')
        assert station.data['summary'] == '人工修改' and station.data['registerUrl'].endswith('aff=preserve&utm_source=owner')
        assert load_auth(db, db.get(Record, first['accountId']))['session']['accessToken'] == 'preserved-token'
        assert len(list(db.scalars(select(Record).where(Record.module == 'stations', Record.slug == 'enroll-fixture')))) == 1
