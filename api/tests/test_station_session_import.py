import copy
import json

import httpx
import pytest
from fastapi import HTTPException

from app.db import SessionLocal
from app.models import Credential, Record
from app.station_session_import import import_session, session_from_har
from app.station_source_auth import load_auth, save_auth
from .test_station_source_auth import account, public_example_dns


def archive(*entries):
    return {'log': {'entries': list(entries)}}


def entry(base='https://example.com', path='/api/v1/auth/me', headers=None, response=None):
    return {'startedDateTime': '2026-12-13T00:00:00Z', 'request': {'url': base + path, 'method': 'GET',
            'headers': [{'name': k, 'value': v} for k, v in (headers or {'Authorization': 'Bearer private-access'}).items()]},
            'response': {'status': 200, 'content': {'text': json.dumps(response or {})}}}


def test_exact_origin_and_profile_only():
    data = archive(entry('https://foreign.example'), entry(path='/api/v1/admin/users'), entry(),
                   entry(base='https://example.com.evil.example'), entry(base='https://example.com:444'))
    session = session_from_har(data, 'https://example.com', 'Sub2API')
    assert session == {'accessToken': 'private-access', 'cookies': []}
    with pytest.raises(ValueError):
        session_from_har(archive(entry('https://foreign.example')), 'https://example.com', 'Sub2API')


def test_sanitized_archive_is_rejected_not_treated_as_logged_in():
    data = entry(); data['request']['headers'] = []
    with pytest.raises(ValueError, match='含敏感数据'):
        session_from_har(archive(data), 'https://example.com', 'Sub2API')


def test_new_api_headers_and_auth_cookie_only():
    data = entry(path='/api/user/self', headers={'New-Api-User': '123', 'Cookie': 'session=private-cookie; _ga=analytics; cf_clearance=browser-only'})
    data['request']['cookies'] = [{'name': 'tracking', 'value': 'do-not-copy'}]
    session = session_from_har(archive(data), 'https://example.com', 'New API')
    assert session == {'userId': 123, 'cookies': [{'name': 'session', 'value': 'private-cookie', 'path': '/'}]}


def test_yomi_bearer_and_session_id():
    data = entry(path='/api/user/self', headers={'Authorization': 'Bearer yomi-token', 'X-Auth-Session': 'yomi-sid'})
    assert session_from_har(archive(data), 'https://example.com', 'Yomi API')['sessionId'] == 'yomi-sid'


def test_only_matching_same_origin_refresh_response_is_copied():
    refresh = entry(path='/api/v1/auth/refresh', response={'code': 0, 'data': {'access_token': 'private-access', 'refresh_token': 'private-refresh'}})
    refresh['request']['method'] = 'POST'
    other = copy.deepcopy(refresh)
    other['request']['url'] = 'https://foreign.example/api/v1/auth/refresh'
    data = archive(entry(), refresh, other)
    assert session_from_har(data, 'https://example.com', 'Sub2API')['refreshToken'] == 'private-refresh'
    refresh['response']['content']['text'] = json.dumps({'data': {'access_token': 'wrong', 'refresh_token': 'wrong'}})
    assert 'refreshToken' not in session_from_har(data, 'https://example.com', 'Sub2API')


@pytest.mark.parametrize('headers', [{'Authorization': 'Bearer x\r\nInjected: yes'}, {'New-Api-User': '-1'}, {'New-Api-User': '１２３'}])
def test_malformed_headers_rejected(headers):
    with pytest.raises(ValueError):
        session_from_har(archive(entry(path='/api/user/self', headers=headers)), 'https://example.com', 'New API')


def test_verified_import_encrypted_and_preserves_password(client):
    created = account(client)
    calls = []
    def handler(request):
        calls.append(request)
        assert request.method == 'GET' and request.url.path == '/api/v1/auth/me'
        assert request.headers['authorization'] == 'Bearer imported-private'
        return httpx.Response(200, json={'code': 0, 'data': {'id': 33, 'email': 'metadata@example.com'}})
    with SessionLocal() as db:
        row = db.get(Record, created['id']); previous = load_auth(db, row)
        previous.update(blocked=True, session={'accessToken': 'obsolete'})
        save_auth(db, row, previous); db.commit()
        result = import_session(db, row.id, row.version, 'https://example.com', {'accessToken': 'imported-private'}, transport=httpx.MockTransport(handler))
        db.commit()
        saved = load_auth(db, row)
        assert saved['password'] == previous['password'] and 'blocked' not in saved
        assert saved['session']['accessToken'] == 'imported-private'
        assert result['verified'] and not result['hasRefreshToken']
        assert 'imported-private' not in json.dumps(row.data)
        assert 'imported-private' not in db.get(Credential, row.id).encrypted_secret
        assert 'imported-private' not in client.get('/api/v1/admin/records/station-source-accounts/' + row.id + '/').text
    assert len(calls) == 1


@pytest.mark.parametrize('kind', ['expired', 'wrong-identity', 'no-identity', 'network', 'captcha'])
def test_failed_verification_preserves_old_credentials_without_login(client, kind):
    created = account(client)
    calls = []
    def handler(request):
        calls.append(request)
        if kind == 'network':
            raise httpx.ConnectError('private-access should not leak', request=request)
        if kind == 'expired':
            return httpx.Response(401, json={'message': 'private-access'})
        if kind == 'captcha':
            return httpx.Response(403, text='private-access captcha')
        return httpx.Response(200, json={'code': 0, 'data': {} if kind == 'no-identity' else {'email': 'wrong@example.com'}})
    with SessionLocal() as db:
        row = db.get(Record, created['id']); original = db.get(Credential, row.id).encrypted_secret
        with pytest.raises(HTTPException) as exc:
            import_session(db, row.id, row.version, 'https://example.com', {'accessToken': 'private-access'}, transport=httpx.MockTransport(handler))
        assert 'private-access' not in str(exc.value.detail)
        db.commit()
        assert db.get(Credential, row.id).encrypted_secret == original
    assert len(calls) == 1 and calls[0].method == 'GET'


def test_origin_or_version_changes_rejected_before_request(client):
    created = account(client)
    def no_network(request):
        pytest.fail('must not make a request')
    with SessionLocal() as db:
        row = db.get(Record, created['id'])
        for base, version in [('https://foreign.example', row.version), ('https://example.com', row.version + 1)]:
            with pytest.raises(HTTPException):
                import_session(db, row.id, version, base, {'accessToken': 'private-access'}, transport=httpx.MockTransport(no_network))


@pytest.mark.parametrize('adapter', ['New API', 'Yomi API'])
def test_new_api_and_yomi_import_preserves_session_headers(client, adapter):
    created = account(client, adapter=adapter)
    def handler(request):
        assert request.headers['new-api-user'] == '31'
        assert request.headers['x-auth-session'] == 'browser-session'
        assert request.headers['cookie'] == 'session=browser-cookie'
        return httpx.Response(200, json={'success': True, 'data': {'id': 31, 'email': 'metadata@example.com'}})
    with SessionLocal() as db:
        row = db.get(Record, created['id'])
        result = import_session(db, row.id, row.version, 'https://example.com',
                                {'accessToken': 'browser-token', 'userId': 31, 'sessionId': 'browser-session',
                                 'cookies': [{'name': 'session', 'value': 'browser-cookie'}]}, transport=httpx.MockTransport(handler))
        db.commit()
        assert result['verified'] and load_auth(db, row)['session']['userId'] == 31


def test_concurrent_credential_change_not_overwritten(client):
    created = account(client)
    def handler(request):
        with SessionLocal() as other:
            row = other.get(Record, created['id'])
            auth = load_auth(other, row); auth['session'] = {'accessToken': 'newer-session'}
            save_auth(other, row, auth); other.commit()
        return httpx.Response(200, json={'code': 0, 'data': {'email': 'metadata@example.com'}})
    with SessionLocal() as db:
        row = db.get(Record, created['id'])
        with pytest.raises(HTTPException, match='验证期间'):
            import_session(db, row.id, row.version, 'https://example.com', {'accessToken': 'imported-private'}, transport=httpx.MockTransport(handler))
        assert load_auth(db, row)['session']['accessToken'] == 'newer-session'


def renewal(access='renewed', sid='renewed-sid', base='https://example.com'):
    item = entry(base=base, path='/api/user/auth/refresh', response={'success': True, 'data': {
        'access_token': access, 'session': {'sid': sid}, 'user': {'id': 31}}})
    item['request']['method'] = 'POST'
    item['request']['headers'] = [{'name': 'Cookie', 'value': 'new_api_refresh=old; cf_clearance=ignored'}]
    item['response']['headers'] = [{'name': 'Set-Cookie', 'value': 'new_api_refresh=rotated; Path=/api/user/auth; Secure; HttpOnly'}]
    return item


@pytest.mark.parametrize('adapter', ['New API', 'Yomi API'])
def test_refresh_only_archive_and_rotated_cookie(adapter):
    session = session_from_har(archive(renewal()), 'https://example.com', adapter)
    assert session == {'accessToken': 'renewed', 'sessionId': 'renewed-sid', 'userId': 31,
                       'cookies': [{'name': 'new_api_refresh', 'value': 'rotated', 'path': '/api/user/auth'}]}
    failed = renewal(); failed['response']['content']['text'] = json.dumps({'success': False})
    with pytest.raises(ValueError):
        session_from_har(archive(failed, renewal(base='https://foreign.example')), 'https://example.com', adapter)


def test_unrelated_refresh_not_attached_to_newer_profile():
    profile = entry(path='/api/user/self', headers={'Authorization': 'Bearer newer', 'X-Auth-Session': 'newer-sid'})
    profile['startedDateTime'] = '2026-12-13T00:01:00Z'
    session = session_from_har(archive(renewal(), profile), 'https://example.com', 'New API')
    assert session['accessToken'] == 'newer' and session['cookies'] == []


@pytest.mark.parametrize('adapter', ['New API', 'Yomi API'])
def test_imported_refresh_cookie_renews_without_password(client, adapter):
    from app.station_source_auth import ConsoleSession
    created = account(client, adapter=adapter)
    calls = []
    def handler(request):
        calls.append(request.url.path)
        if request.url.path.endswith('/refresh'):
            assert request.headers['cookie'] == 'new_api_refresh=rotated'
            assert 'authorization' not in request.headers
            return httpx.Response(200, json={'success': True, 'data': {'access_token': 'fresh',
                'session': {'sid': 'fresh-sid'}, 'user': {'id': 31}}},
                headers={'set-cookie': 'new_api_refresh=next; Path=/api/user/auth; Secure; HttpOnly'})
        assert not request.headers.get('cookie')
        if request.url.path == '/api/pricing' and request.headers['authorization'] == 'Bearer renewed':
            return httpx.Response(401)
        return httpx.Response(200, json={'success': True, 'data': {'email': 'metadata@example.com', 'id': 31}})
    with SessionLocal() as db:
        row = db.get(Record, created['id'])
        packet = session_from_har(archive(renewal()), 'https://example.com', adapter)
        result = import_session(db, row.id, row.version, 'https://example.com', packet, transport=httpx.MockTransport(handler))
        assert result['hasRefreshCookie']
        db.commit()
        auth = load_auth(db, row)
        remote = ConsoleSession(row, auth, transport=httpx.MockTransport(handler))
        remote.get('/api/pricing')
        assert auth['session']['accessToken'] == 'fresh'
        assert auth['session']['cookies'][0]['value'] == 'next'
    assert calls == ['/api/user/self', '/api/pricing', '/api/user/auth/refresh', '/api/pricing']


def test_explicit_browser_account_rebinding_checks_live_id_and_drops_wrong_password(client):
    from app.station_source_auth import ConsoleSession
    created = account(client, adapter='New API')
    def handler(request):
        return httpx.Response(200, json={'success': True, 'data': {'id': 31, 'username': 'exported-user'}})
    with SessionLocal() as db:
        row = db.get(Record, created['id'])
        packet = {'accessToken': 'browser-access', 'userId': 32}
        with pytest.raises(HTTPException, match='身份'):
            import_session(db, row.id, row.version, 'https://example.com', packet,
                           allow_identity_update=True, transport=httpx.MockTransport(handler))
        packet['userId'] = 31
        result = import_session(db, row.id, row.version, 'https://example.com', packet,
                                allow_identity_update=True, transport=httpx.MockTransport(handler))
        assert result['identityUpdated'] and row.data['account'] == 'exported-user'
        auth = load_auth(db, row)
        assert 'password' not in auth and auth['sessionOnly']
        remote = ConsoleSession(row, auth, transport=httpx.MockTransport(lambda req: pytest.fail('no password retry')))
        with pytest.raises(HTTPException, match='重新授权'):
            remote.login()
        assert auth['session']['accessToken'] == 'browser-access'
