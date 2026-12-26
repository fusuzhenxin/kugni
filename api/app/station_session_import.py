"""Explicit, operator-assisted session import. Never reads a browser profile.

Only an exported HAR's successful profile or supported renewal is accepted. The
archive stays local; a minimal session is verified against the configured
origin before replacing the encrypted credential. Import never tries a password.
"""
import copy
import base64
import json
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from http.cookies import SimpleCookie
from urllib.parse import urlsplit

PROFILE_PATHS = {'Sub2API': '/api/v1/auth/me', 'New API': '/api/user/self',
                 'Yomi API': '/api/user/self'}
REFRESH_PATHS = {'Sub2API': '/api/v1/auth/refresh', 'New API': '/api/user/auth/refresh',
                 'Yomi API': '/api/user/auth/refresh'}
MAX_ARCHIVE = 64 * 1024 * 1024
AUTH_COOKIES = {'session', 'session_id', 'sessionid', 'sid', 'new_api_refresh'}


def cookie_value(cookie, base):
    """Keep only auth cookies, scoped to the configured origin and auth path."""
    name = cookie.get('name')
    if name not in AUTH_COOKIES:
        return None
    domain = str(cookie.get('domain') or '').lstrip('.').lower()
    host = urlsplit(base).hostname
    if domain and host != domain and not host.endswith('.' + domain):
        return None
    path = cookie.get('path') or '/'
    if not isinstance(path, str) or not path.startswith('/') or path.startswith('//') or any(ord(c) < 32 for c in path):
        raise ValueError('登录 Cookie 路径无效')
    result = {'name': name, 'value': safe_secret(cookie.get('value')), 'path': path}
    expiry = cookie.get('expires')
    if expiry is not None:
        if type(expiry) not in [int, float]:
            raise ValueError('登录 Cookie 有效期无效')
        result['expires'] = expiry
    return result


def renewal_cookies(request, response, base, started):
    values = {}
    # Only cookies actually sent to this refresh endpoint can be reused.
    supplied = list(request.get('cookies') or [])
    raw = headers_of(request).get('cookie')
    if raw:
        parsed = SimpleCookie(); parsed.load(raw)
        supplied.extend({'name': n, 'value': m.value} for n, m in parsed.items())
    for item in supplied:
        item = dict(item)
        if isinstance(item.get('expires'), str):
            expiry = item.pop('expires')
            if expiry:
                item['expires'] = datetime.fromisoformat(expiry.replace('Z', '+00:00')).timestamp()
        value = cookie_value(item, base)
        if value: values[(value['name'], value['path'])] = value
    for item in response.get('headers') or []:
        if str(item.get('name', '')).lower() != 'set-cookie': continue
        parsed = SimpleCookie(); parsed.load(item.get('value', ''))
        for name, morsel in parsed.items():
            if name not in AUTH_COOKIES: continue
            candidate = {'name': name, 'value': morsel.value, 'domain': morsel['domain'], 'path': morsel['path'] or '/'}
            if morsel['max-age']:
                candidate['expires'] = datetime.fromisoformat(started.replace('Z', '+00:00')).timestamp() + int(morsel['max-age'])
            elif morsel['expires']:
                candidate['expires'] = parsedate_to_datetime(morsel['expires']).timestamp()
            # A rotated cookie supersedes any request copy, even if its path changed.
            if cookie_value({**candidate, 'value': morsel.value or 'deleted'}, base) is None: continue
            values = {k: v for k, v in values.items() if k[0] != name}
            if morsel.value and int(morsel['max-age'] or 1) > 0:
                value = cookie_value(candidate, base)
                values[(name, value['path'])] = value
    return list(values.values())


def access_expiry(token):
    """Display hint only; signature/identity verification is done by the server."""
    try:
        payload = token.split('.')[1]
        expiry = json.loads(base64.urlsafe_b64decode(payload + '=' * (-len(payload) % 4))).get('exp')
        if type(expiry) in [int, float]:
            return datetime.fromtimestamp(expiry, timezone.utc).isoformat()
    except (ValueError, TypeError, IndexError, AttributeError, OverflowError, OSError):
        pass
    return ''


def origin(value):
    parts = urlsplit(value)
    if parts.scheme != 'https' or not parts.hostname or parts.username or parts.password or parts.port not in [None, 443]:
        raise ValueError('仅接受已配置的 HTTPS 控制台来源')
    return 'https://' + parts.hostname.lower()


def safe_secret(value):
    if not isinstance(value, str) or not value or len(value) > 32768 or any(ord(c) < 32 or ord(c) == 127 for c in value):
        raise ValueError('会话字段无效，请重新导出')
    return value


def headers_of(request):
    headers = {}
    for item in request.get('headers', []):
        key = str(item.get('name', '')).lower()
        if key in ['authorization', 'cookie', 'new-api-user', 'x-auth-session']:
            if key in headers:
                raise ValueError('授权请求包含重复凭证头')
            headers[key] = safe_secret(item.get('value'))
    return headers


def session_from_har(archive, base_url, adapter):
    """Extract only one exact origin; ignore other tabs and all request bodies.

    Sub2API refresh tokens are optional and taken only from a successful refresh
    response returning the *same* access token as the selected profile request.
    A normal page reload need not contain a refresh token; don't promise renewal.
    """
    if adapter not in PROFILE_PATHS:
        raise ValueError('当前导入仅支持 Sub2API、New API 和 Yomi API')
    base = origin(base_url)
    entries = (archive.get('log') or {}).get('entries')
    if not isinstance(entries, list) or len(entries) > 100000:
        raise ValueError('不是有效的 HAR 文件')
    matches, renewals = [], []
    for entry in entries:
        request, response = entry.get('request') or {}, entry.get('response') or {}
        try:
            if (origin(request.get('url', '')) != base or request.get('method') != 'POST'
                    or urlsplit(request['url']).path != REFRESH_PATHS[adapter] or response.get('status') != 200):
                continue
            envelope = json.loads((response.get('content') or {}).get('text') or '{}')
            data = envelope.get('data') or {}
            if adapter == 'Sub2API': continue
            if envelope.get('success') is not True: continue
            identity, sid = (data.get('user') or {}).get('id'), (data.get('session') or {}).get('sid')
            if type(identity) != int or identity <= 0: continue
            candidate = {'accessToken': safe_secret(data.get('access_token')), 'sessionId': safe_secret(sid),
                         'userId': identity, 'cookies': renewal_cookies(request, response, base, str(entry.get('startedDateTime') or ''))}
            renewals.append((str(entry.get('startedDateTime') or ''), candidate))
        except (ValueError, TypeError, AttributeError, OverflowError):
            continue
    for entry in entries:
        request, response = entry.get('request') or {}, entry.get('response') or {}
        try:
            url = request.get('url', '')
            if origin(url) != base or urlsplit(url).path != PROFILE_PATHS[adapter]:
                continue
        except (ValueError, TypeError):
            continue
        if request.get('method') != 'GET' or response.get('status') != 200:
            continue
        headers = headers_of(request)
        session = {}
        authorization = headers.get('authorization', '')
        if authorization:
            if not authorization.lower().startswith('bearer '):
                continue
            session['accessToken'] = safe_secret(authorization[7:])
        raw_cookies = request.get('cookies') or []
        cookies = {}
        for cookie in raw_cookies:
            cookies[safe_secret(cookie.get('name'))] = safe_secret(cookie.get('value'))
        if headers.get('cookie'):
            parsed = SimpleCookie()
            parsed.load(headers['cookie'])
            cookies.update({name: safe_secret(item.value) for name, item in parsed.items()})
        # Omit analytics/security cookies, and bind auth cookies to this one origin.
        session['cookies'] = [{'name': name, 'value': value, 'path': '/'} for name, value in cookies.items()
                              if name.lower() in ['session', 'session_id', 'sessionid', 'sid']]
        if adapter == 'Sub2API' and not session.get('accessToken'):
            continue
        if adapter in ['New API', 'Yomi API']:
            if headers.get('x-auth-session'):
                session['sessionId'] = headers['x-auth-session']
            if headers.get('new-api-user'):
                identity = headers['new-api-user']
                if not identity.isascii() or not identity.isdigit() or int(identity) <= 0:
                    raise ValueError('授权请求用户标识无效')
                session['userId'] = int(identity)
            if not session.get('accessToken') and not session['cookies']:
                continue
        matches.append((str(entry.get('startedDateTime') or ''), session))
    # Pair a profile with its own renewal only; never attach another session's cookie.
    for _, candidate in matches:
        paired = [r for r in renewals if r[1]['accessToken'] == candidate.get('accessToken')
                  and (not candidate.get('sessionId') or candidate['sessionId'] == r[1]['sessionId'])]
        if paired:
            renewed = max(paired, key=lambda item: item[0])[1]
            candidate.update(renewed)
    matches.extend(renewals)
    if not matches:
        raise ValueError('文件中没有该站的有效账号请求及登录凭证；请开启含敏感数据的 HAR 导出，刷新已登录页面后再导出')
    session = max(matches, key=lambda item: item[0])[1]
    if adapter == 'Sub2API':
        for entry in entries:
            request, response = entry.get('request') or {}, entry.get('response') or {}
            try:
                if (origin(request.get('url', '')) != base or request.get('method') != 'POST'
                        or urlsplit(request['url']).path != REFRESH_PATHS[adapter] or response.get('status') != 200):
                    continue
                data = json.loads((response.get('content') or {}).get('text') or '{}')
                data = data.get('data') or {}
                if data.get('access_token') == session['accessToken'] and data.get('refresh_token'):
                    session['refreshToken'] = safe_secret(data['refresh_token'])
            except (ValueError, TypeError, AttributeError):
                continue
    return session


def import_session(db, account_id, expected_version, base_url, session, *, transport=None, allow_identity_update=False):
    """Verify GET /me or /self once, then persist atomically; no login fallback."""
    from fastapi import HTTPException
    from sqlalchemy import select
    from .models import Record, now
    from .station_source_auth import ACCOUNT_MODULE, ConsoleSession, load_auth, save_auth

    row = db.get(Record, account_id)
    if not row or row.module != ACCOUNT_MODULE or row.status != '启用':
        raise HTTPException(409, '采集账号不存在或已停用')
    if row.version != expected_version or origin(row.data['baseUrl']) != origin(base_url):
        raise HTTPException(409, '账号配置已变化或控制台地址不匹配，请重新核对')
    adapter = row.data['adapter']
    if adapter not in PROFILE_PATHS:
        raise HTTPException(422, '该账号系统暂不支持会话导入')
    if not isinstance(session, dict) or set(session) - {'accessToken', 'refreshToken', 'sessionId', 'userId', 'cookies'}:
        raise HTTPException(422, '会话字段不符合导入格式')
    candidate = copy.deepcopy(session)
    for key in ['accessToken', 'refreshToken', 'sessionId']:
        if key in candidate:
            safe_secret(candidate[key])
    if 'userId' in candidate and (type(candidate['userId']) != int or candidate['userId'] <= 0):
        raise HTTPException(422, '会话用户标识无效')
    cookies = candidate.get('cookies', [])
    if not isinstance(cookies, list) or len(cookies) > 20:
        raise HTTPException(422, '会话 Cookie 格式无效')
    candidate['cookies'] = [value for c in cookies if isinstance(c, dict)
                            if (value := cookie_value(c, origin(base_url))) is not None]
    if not candidate.get('accessToken') and not candidate['cookies']:
        raise HTTPException(422, '缺少有效登录会话')
    if adapter == 'Sub2API' and not candidate.get('accessToken'):
        raise HTTPException(422, '缺少有效访问令牌')
    original_auth = load_auth(db, row)
    auth = {**copy.deepcopy(original_auth), 'session': candidate}
    auth.pop('blocked', None)
    remote = ConsoleSession(row, auth, transport=transport)
    try:
        profile = remote.unpack(remote.request_raw('GET', PROFILE_PATHS[adapter]))
    except Exception:
        # Never forward a remote response or exception, and never attempt password login.
        raise HTTPException(409, '服务器未能验证会话；可能已过期、绑定浏览器或受访问验证限制。原凭证未修改') from None
    if not isinstance(profile, dict):
        raise HTTPException(409, '远端未返回账号资料，原凭证未修改')
    identities = {str(profile.get(key) or '').strip().casefold() for key in ['email', 'username']}
    identity_changed = str(original_auth.get('account') or '').strip().casefold() not in identities
    if identity_changed:
        # Explicit operator-assisted import may bind the account actually exported
        # by the user. Require the exact live user ID, never reuse another login's password.
        if not allow_identity_update or not candidate.get('userId') or type(profile.get('id')) != int or candidate['userId'] != profile.get('id'):
            raise HTTPException(409, '会话身份与保存的采集账号不一致，原凭证未修改')
        identity = str(profile.get('email') or profile.get('username') or '').strip()
        if not identity:
            raise HTTPException(409, '远端未返回账号身份，原凭证未修改')
        auth.update(account=identity, sessionOnly=True)
        auth.pop('password', None)
    if adapter in ['New API', 'Yomi API']:
        user_id = profile.get('id')
        if type(user_id) == int and user_id > 0:
            if candidate.get('userId') and candidate['userId'] != user_id:
                raise HTTPException(409, '远端用户标识不匹配，原凭证未修改')
            candidate['userId'] = user_id
    imported_at = now().isoformat()
    candidate.update(lastLoginAt=imported_at, importedAt=imported_at, expiresAt=access_expiry(candidate.get('accessToken', '')))
    # Lock only after the outbound request, then reject concurrent edits.
    current = db.scalar(select(Record).where(Record.id == account_id).with_for_update().execution_options(populate_existing=True))
    if not current or current.status != '启用' or current.version != expected_version or load_auth(db, current) != original_auth:
        raise HTTPException(409, '验证期间账号或会话已变化，请重新导入')
    save_auth(db, current, auth)
    current.data = {**current.data, 'authState': '已登录', 'lastAuthError': '', 'lastUsedAt': imported_at,
                    'lastLoginAt': imported_at, 'sessionExpiresAt': candidate['expiresAt'], 'sessionImportedAt': imported_at}
    if identity_changed: current.data = {**current.data, 'account': auth['account']}
    current.version += 1
    db.flush()
    return {'accountId': account_id, 'verified': True, 'hasRefreshToken': bool(candidate.get('refreshToken')),
            'hasRefreshCookie': any(c['name'] == 'new_api_refresh' for c in candidate['cookies']),
            'identityUpdated': identity_changed,
            'importedAt': imported_at}
