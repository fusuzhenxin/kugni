"""Real protocol adapters and queue submission. No guessed model identity or fake scores."""
import ipaddress
import json
import re
import socket
import secrets
import time
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import httpx
from croniter import croniter
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .models import Credential, Execution, Record, Report, User, now
from .security import decrypt, encrypt, rate_limit, require_user
from .probe_limits import DEFAULT_TIMEOUT, MAX_TIMEOUT

router = APIRouter(prefix='/tests', tags=['检测与报告'])
PROTOCOLS = ['OpenAI Chat Completions', 'OpenAI Responses', 'Anthropic Messages', 'Google Gemini']
ITEMS = ['中转站检测', '基础可用性', '延迟与成功率', '流式性能', '糖果测试', '模型指纹', '鹈鹕测试']


def validate_target(url: str):
    parsed = urlparse(url)
    if parsed.scheme not in ['http', 'https'] or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise HTTPException(422, '接口地址需为不含账号、查询参数或片段的 HTTP/HTTPS 基础地址')
    try:
        addresses = {x[4][0] for x in socket.getaddrinfo(parsed.hostname, parsed.port or (443 if parsed.scheme == 'https' else 80), type=socket.SOCK_STREAM)}
    except OSError:
        raise HTTPException(422, '接口域名解析失败')
    if not addresses or (not settings().allow_private_targets and any(not ipaddress.ip_address(ip).is_global for ip in addresses)):
        raise HTTPException(422, '检测仅支持公开互联网接口地址')
    return parsed, sorted(addresses)[0]


def request_target(method, url, headers=None, body=None, timeout=30):
    # Validate every destination, then pin the resolved IP for the connection. Redirects
    # and environment proxies are disabled; TLS still verifies the original hostname.
    parsed, ip = validate_target(url)
    target = httpx.URL(url).copy_with(host=ip)
    host = parsed.hostname + (':' + str(parsed.port) if parsed.port else '')
    with httpx.Client(timeout=timeout, follow_redirects=False, trust_env=False) as client:
        response = client.request(method, target, headers={**(headers or {}), 'Host': host}, json=body, extensions={'sni_hostname': parsed.hostname})
        if len(response.content) > 2_000_000:
            raise ValueError('接口响应超过 2 MB 限制')
        response.raise_for_status()
        return response.json()


def endpoint(base, suffix, family='openai'):
    base = re.sub(r'/(chat/completions|responses|messages|models)$', '', base.rstrip('/'), flags=re.I)
    if family == 'gemini':
        return (base if re.search(r'/v1(?:beta)?$', base) else base + '/v1beta') + suffix
    return (base if base.endswith('/v1') else base + '/v1') + suffix


def discover_with_secret(base, secret, protocols, timeout=30):
    from .protocol_selection import advertised_protocols
    models, errors = [], []
    for protocol in protocols:
        try:
            if protocol == 'Google Gemini':
                data = request_target('GET', endpoint(base, '/models', 'gemini'), {'x-goog-api-key': secret}, timeout=timeout)
                values = [{'id': m['name'].removeprefix('models/'), 'name': m.get('displayName', m['name']), 'supportedProtocols': [protocol]} for m in data.get('models', []) if isinstance(m, dict) and isinstance(m.get('name'), str) and 'generateContent' in m.get('supportedGenerationMethods', ['generateContent'])]
            elif protocol == 'Anthropic Messages':
                data = request_target('GET', endpoint(base, '/models'), {'x-api-key': secret, 'anthropic-version': '2023-06-01'}, timeout=timeout)
                values = [{'id': m['id'], 'name': m.get('display_name', m['id']), 'supportedProtocols': advertised_protocols(m)} for m in data.get('data', []) if isinstance(m, dict) and isinstance(m.get('id'), str)]
            else:
                data = request_target('GET', endpoint(base, '/models'), {'Authorization': 'Bearer ' + secret}, timeout=timeout)
                values = [{'id': m['id'], 'name': m.get('name', m['id']), 'supportedProtocols': advertised_protocols(m)} for m in data.get('data', []) if isinstance(m, dict) and isinstance(m.get('id'), str)]
            models += [{**m, 'protocol': protocol} for m in values if isinstance(m.get('id'), str) and len(m['id']) <= 180][:500]
        except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError, HTTPException) as exc:
            errors.append({'protocol': protocol, 'error': safe_error(exc), 'status': exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else None, 'transportError': isinstance(exc, httpx.TransportError)})
    return models, errors


def discover_models(db, key):
    credential = db.get(Credential, key.id)
    if not credential or key.status != '启用': raise HTTPException(409, '凭证未配置或已停用')
    if key.data.get('expires') and key.data['expires'] < now().date().isoformat(): raise HTTPException(409, '凭证已过期')
    models, errors = discover_with_secret(key.data['baseUrl'], decrypt(credential.encrypted_secret), key.data.get('protocols', []))
    key.data = {**key.data, 'discoveredModels': models, 'discoveryErrors': errors, 'discoveredAt': now().isoformat()}
    return models


def safe_error(exc):
    from .output_limits import OutputLimitUnavailable
    if isinstance(exc, OutputLimitUnavailable): return exc.public_message
    if isinstance(exc, httpx.HTTPStatusError): return '接口返回 HTTP ' + str(exc.response.status_code)
    if isinstance(exc, httpx.TimeoutException):
        phase = {'connecting': '建立连接或等待响应头', 'waiting_first_text': '等待首段输出', 'receiving': '接收模型输出'}.get(getattr(exc, 'phase', ''), '等待接口响应')
        seconds = getattr(exc, 'timeoutSeconds', None)
        return '连接超时（建立连接）' if isinstance(exc, httpx.ConnectTimeout) else f'请求超时（{phase}' + (f'，本次请求上限 {seconds} 秒）' if seconds else '）')
    if isinstance(exc, HTTPException): return str(exc.detail)
    if isinstance(exc, httpx.HTTPError): return '网络或 TLS 连接失败'
    return '响应格式不符合接口协议'


def validate_plan(db, data):
    bindings = data.get('bindings', [])
    if not isinstance(bindings, list) or not bindings or len(bindings) > 20:
        raise HTTPException(422, '请选择 1–20 组 Key 与模型')
    if not data.get('items') or any(v not in ITEMS for v in data['items']): raise HTTPException(422, '请选择有效测试项目')
    count = 0
    station = data.get('station')
    for binding in bindings:
        key = db.get(Record, binding.get('keyId'))
        if not key or key.module != 'test-keys' or key.status != '启用' or key.data.get('station') != station:
            raise HTTPException(422, 'Key 不属于所选站点、已停用或不存在')
        if key.data.get('expires') and key.data['expires'] < now().date().isoformat(): raise HTTPException(422, '计划包含过期 Key')
        if binding.get('protocol') not in PROTOCOLS or binding['protocol'] not in key.data.get('protocols', []): raise HTTPException(422, 'Key 不支持所选协议')
        offered = {m['id'] for m in key.data.get('discoveredModels', []) if m['protocol'] == binding['protocol']}
        models = binding.get('models', [])
        if not models or any(m not in offered for m in models): raise HTTPException(422, '请先自动获取模型，并从该 Key 的可用模型中选择')
        count += len(models)
    if count > 50: raise HTTPException(422, '单个计划最多 50 个 Key/模型组合')
    for field, low, high, default in [('timeout', 5, MAX_TIMEOUT, DEFAULT_TIMEOUT), ('retries', 0, 3, 1), ('concurrency', 1, 4, 2)]:
        try:
            value = int(default if data.get(field) in [None, ''] else data[field])
        except (TypeError, ValueError):
            raise HTTPException(422, field + '需要整数')
        if not low <= value <= high: raise HTTPException(422, f'{field} 需在 {low}–{high} 范围')
        data[field] = value
    if data.get('schedule') == '间隔执行' and not 1 <= int(data.get('interval') or 0) <= 10080: raise HTTPException(422, '执行间隔需为 1–10080 分钟')
    if data.get('schedule') == 'Cron 表达式' and not croniter.is_valid(data.get('cron', '')): raise HTTPException(422, 'Cron 表达式无效')
    if data.get('schedule') == '每日定时' and not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', data.get('dailyTime', '')): raise HTTPException(422, '请选择每日执行时间')
    if data.get('timezone', 'Asia/Shanghai') not in ['Asia/Shanghai', 'UTC']: raise HTTPException(422, '时区不支持')
    return data


def next_run(data, current=None):
    zone = ZoneInfo(data.get('timezone', 'Asia/Shanghai'))
    current = (current or now()).replace(tzinfo=ZoneInfo('UTC')).astimezone(zone)
    schedule = data.get('schedule', '仅手动')
    if schedule == '间隔执行': target = current + timedelta(minutes=int(data.get('interval', 60)))
    elif schedule == '每日定时':
        hour, minute = map(int, data['dailyTime'].split(':'))
        target = current.replace(hour=hour, minute=minute, second=0, microsecond=0)
        if target <= current: target += timedelta(days=1)
    elif schedule == 'Cron 表达式': target = croniter(data['cron'], current).get_next(datetime)
    else: return None
    return target.astimezone(ZoneInfo('UTC')).replace(tzinfo=None).isoformat()


def queue_plan(db, user_id, plan, dedupe_key=None):
    data = validate_plan(db, dict(plan.data))
    if dedupe_key and db.scalar(select(Execution).where(Execution.dedupe_key == dedupe_key)):
        return None
    targets = [dict(keyId=b['keyId'], model=model, protocol=b['protocol'], items=data['items'], station=data.get('station')) for b in data['bindings'] for model in b['models']]
    job = Execution(plan_id=plan.id, owner_id=user_id, name=plan.name, targets=targets, settings={k: data.get(k) for k in ['timeout', 'retries', 'concurrency', 'publishPolicy']}, total=sum(len(t['items']) for t in targets), dedupe_key=dedupe_key)
    from .test_content import snapshots
    content = snapshots(db, data['items'])
    if '糖果测试' in content and not content['糖果测试']['questions']:
        raise HTTPException(409, '糖果测试暂无启用题目，请先配置题库')
    job.settings = {**job.settings, '_testContent': content}
    db.add(job)
    db.flush()
    return job


def execution_action(db, user, module, row, action):
    if isinstance(row, Record) and row.module == 'plans' and action == 'run':
        return queue_plan(db, user.id, row)
    if not isinstance(row, Execution): raise HTTPException(422, '不是可执行任务')
    if action == 'cancel':
        if row.status not in ['queued', 'running']: raise HTTPException(409, '当前任务不能取消')
        row.status = 'cancelled'
        return row
    if action in ['run', 'retry']:
        if row.status not in ['failed', 'cancelled', 'completed']: raise HTTPException(409, '任务正在等待或执行中')
        if row.settings.get('ephemeralSecret') is None and not row.plan_id:
            raise HTTPException(409, '临时凭证已清除，请重新提交检测')
        job = Execution(name=row.name + ' · 重试', owner_id=row.owner_id, plan_id=row.plan_id, targets=row.targets, settings={**row.settings}, total=row.total)
        db.add(job)
        db.flush()
        return job
    raise HTTPException(422, '操作不支持')


def call_model(base, secret, protocol, model, prompt, timeout, max_tokens=256):
    start = time.perf_counter()
    if protocol == 'Anthropic Messages':
        data = request_target('POST', endpoint(base, '/messages'), {'x-api-key': secret, 'anthropic-version': '2023-06-01'}, {'model': model, 'max_tokens': max_tokens, 'messages': [{'role': 'user', 'content': prompt}]}, timeout)
        text = ''.join(x.get('text', '') for x in data.get('content', []) if x.get('type') == 'text')
    elif protocol == 'Google Gemini':
        data = request_target('POST', endpoint(base, '/models/' + model + ':generateContent', 'gemini'), {'x-goog-api-key': secret}, {'contents': [{'parts': [{'text': prompt}]}], 'generationConfig': {'maxOutputTokens': max_tokens}}, timeout)
        text = ''.join(p.get('text', '') for c in data.get('candidates', []) for p in c.get('content', {}).get('parts', []))
    elif protocol == 'OpenAI Responses':
        data = request_target('POST', endpoint(base, '/responses'), {'Authorization': 'Bearer ' + secret}, {'model': model, 'input': prompt, 'max_output_tokens': max_tokens}, timeout)
        text = ''.join(c.get('text', '') for o in data.get('output', []) for c in o.get('content', []) if c.get('type') == 'output_text')
    else:
        data = request_target('POST', endpoint(base, '/chat/completions'), {'Authorization': 'Bearer ' + secret}, {'model': model, 'messages': [{'role': 'user', 'content': prompt}], 'max_tokens': max_tokens, 'temperature': 0}, timeout)
        text = data['choices'][0]['message'].get('content') or ''
    if not isinstance(text, str) or not text.strip(): raise ValueError('empty response')
    return {'text': text[:4000], 'reportedModel': str(data.get('model', model))[:180], 'elapsedMs': round((time.perf_counter() - start) * 1000), 'usage': {k: v for k, v in data.get('usage', data.get('usageMetadata', {})).items() if isinstance(v, (int, float))}}


def perform_test(base, secret, protocol, model, kind, timeout=DEFAULT_TIMEOUT, retries=1, question_count=None, progress=None, cancelled=None, test_config=None, unlimited_output=False):
    if kind == '鹈鹕测试':
        from .pelican_probe import run_pelican
        return run_pelican(base, secret, protocol, model, timeout, progress, cancelled, retries=retries, test_config=test_config)
    if kind == '中转站检测':
        from .relay_probe import run_suite
        return run_suite(base, secret, protocol, model, timeout, progress, cancelled)
    if kind in ['糖果测试', '模型指纹']:
        from .candy_probe import run_candy, run_fingerprint
        return run_candy(base, secret, protocol, model, question_count or 10, timeout, progress, cancelled, test_config=test_config) if kind == '糖果测试' else run_fingerprint(base, secret, protocol, model, timeout, progress, cancelled, unlimited_output=unlimited_output)
    evidence = {'version': 'kugni-probe-1', 'protocol': protocol, 'requestedModel': model, 'testType': kind, 'success': False, 'samples': []}
    score = None
    try:
        if kind == '流式性能':
            from .streaming import stream_model
            result = stream_model(base, secret, protocol, model, timeout, cancelled=cancelled,
                                  progress=(lambda value: progress({'stream': value})) if progress else None)
            evidence['samples'].append(result)
            evidence.update(success=True, ttftMs=result['ttftMs'], tokensPerSecond=result['tokensPerSecond'], measurement=result['measurement'])
        else:
            count = 3 if kind == '延迟与成功率' else 1
            errors = []
            for _ in range(count):
                for attempt in range(retries + 1):
                    try:
                        evidence['samples'].append(call_model(base, secret, protocol, model, '只输出 OK。', timeout))
                        break
                    except (httpx.HTTPError, ValueError, KeyError, HTTPException) as exc:
                        if attempt == retries: errors.append(safe_error(exc))
            success_count = len(evidence['samples'])
            evidence.update(success=success_count > 0, successCount=success_count, total=count, errors=errors, successRate=round(success_count / count * 100, 2), averageLatencyMs=round(sum(s['elapsedMs'] for s in evidence['samples']) / success_count) if success_count else None)
    except (httpx.HTTPError, ValueError, KeyError, HTTPException) as exc:
        evidence['error'] = safe_error(exc)
    return score, evidence


class PublicCheckBody(BaseModel):
    baseUrl: str = Field(max_length=500)
    secret: str = Field(min_length=4, max_length=1000)
    protocol: str = 'auto'
    model: str = Field(min_length=1, max_length=180, pattern=r'^[a-zA-Z0-9._:/-]+$')
    type: str = '中转站检测'
    questionCount: int | None = None


@router.post('/discover/')
def public_discover(body: PublicCheckBody, request: Request, user: User = Depends(require_user), db: Session = Depends(get_db)):
    rate_limit(db, 'discover:' + user.id, 20, 3600)
    validate_target(body.baseUrl)
    if body.protocol not in ['auto', *PROTOCOLS]: raise HTTPException(422, '不支持的接口协议')
    if body.protocol == 'auto':
        from .protocol_selection import discover_auto
        models, errors = discover_auto(body.baseUrl, body.secret, body.model)
    else: models, errors = discover_with_secret(body.baseUrl, body.secret, [body.protocol])
    return {'models': models, 'errors': errors}


@router.post('/executions/', status_code=202)
def public_check(body: PublicCheckBody, user: User = Depends(require_user), db: Session = Depends(get_db)):
    rate_limit(db, 'checks:' + user.id, 10, 3600)
    validate_target(body.baseUrl)
    if body.protocol not in ['auto', *PROTOCOLS] or body.type not in ITEMS: raise HTTPException(422, '不支持的检测协议或项目')
    if body.questionCount is not None and not 1 <= body.questionCount <= 100: raise HTTPException(422, '题量须为 1–100')
    from .test_content import snapshots
    test_content = snapshots(db, [body.type], unlimited_output=True)
    if body.type == '糖果测试':
        available = len(test_content[body.type]['questions'])
        if not available: raise HTTPException(409, '糖果测试暂无启用题目，请联系管理员')
        if body.questionCount and body.questionCount > available: raise HTTPException(409, '题库数量已更新，请刷新页面后重新选择题量')
        body.questionCount = body.questionCount or min(10, available)
    timeout = DEFAULT_TIMEOUT
    from .protocol_selection import preferred_protocol
    protocol = preferred_protocol(body.baseUrl, body.model) if body.protocol == 'auto' else body.protocol
    from .station_comparison import station_for_endpoint
    station_id = station_for_endpoint(db, body.baseUrl)
    job = Execution(name=body.model + ' · ' + body.type, owner_id=user.id, targets=[dict(model=body.model, protocol=protocol, items=[body.type], station=station_id)], settings={'baseUrl': body.baseUrl, 'ephemeralSecret': encrypt(body.secret), 'timeout': timeout, 'retries': 0, 'concurrency': 1, 'publishPolicy': '仅内部', 'questionCount': body.questionCount, 'autoProtocol': body.protocol == 'auto'}, total=1)
    job.settings = {**job.settings, '_testContent': test_content, 'unlimitedOutput': True}
    db.add(job)
    db.commit()
    return {'id': job.id, 'status': job.status}


@router.get('/executions/')
def user_history(user: User = Depends(require_user), db: Session = Depends(get_db)):
    rows = list(db.scalars(select(Execution).where(Execution.owner_id == user.id).order_by(Execution.created_at.desc()).limit(100)))
    reports = list(db.scalars(select(Report).where(Report.execution_id.in_([r.id for r in rows])))) if rows else []
    return {'items': [{'id': r.id, 'name': r.name, 'status': r.status, 'completed': r.completed, 'total': r.total, 'created': r.created_at.isoformat(), 'reports': [dict(id=p.id, model=p.model, type=p.test_type, score=p.score, status=p.status) for p in reports if p.execution_id == r.id]} for r in rows]}


class FingerprintSamplesBody(BaseModel):
    model: str = Field(default='手动样本', max_length=180)
    answers: list[str] = Field(min_length=1, max_length=3)
    expectedCounts: list[int] = Field(default_factory=lambda: [327, 299, 301], min_length=1, max_length=3)


@router.post('/fingerprint-samples/', status_code=201)
def fingerprint_samples(body: FingerprintSamplesBody, user: User = Depends(require_user), db: Session = Depends(get_db)):
    rate_limit(db, 'manual-samples:' + user.id, 20, 3600)
    if any(len(answer) > 60000 for answer in body.answers): raise HTTPException(422, '每题回答最多 60000 字符')
    if any(not 292 <= count <= 332 for count in body.expectedCounts): raise HTTPException(422, '指纹题目要求的数量须为292–332')
    from .modeltrace import analyze, parse_numbers
    samples = []
    for index, answer in enumerate(body.answers):
        numbers = parse_numbers(answer)
        samples.append({'expectedCount': body.expectedCounts[index] if index < len(body.expectedCounts) else 327, 'numbers': numbers, 'count': len(numbers)})
    match = analyze([{'text': answer, 'expectedCount': samples[index]['expectedCount']} for index, answer in enumerate(body.answers)])
    if not match['usedOutputs']: raise HTTPException(422, '没有足够的有效数字回答；请粘贴完整整数序列，每题至少达到要求数量的55%且不少于80个。')
    for sample, diagnostic in zip(samples, match['diagnostics']): sample['accepted'] = diagnostic['accepted']
    job = Execution(name=body.model + ' · 手动数字统计', owner_id=user.id, status='completed', targets=[], settings={}, total=1, completed=1, finished_at=now())
    db.add(job)
    db.flush()
    report = Report(execution_id=job.id, owner_id=user.id, model=body.model or '手动样本', test_type='模型指纹', score=None, evidence={'version': 'modeltrace-global-v1', 'success': True, 'manual': True, 'scored': False, 'complete': match['usedOutputs'] == 3, 'samples': samples, 'fingerprint': match, 'conclusion': match['conclusion']})
    db.add(report)
    db.commit()
    return {'id': report.id}


@router.get('/executions/{id}/')
def execution(id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    job = db.get(Execution, id)
    if not job or job.owner_id != user.id: raise HTTPException(404, '任务不存在')
    target = job.targets[0] if job.targets else {}
    reports = db.scalars(select(Report).where(Report.execution_id == id))
    return {'id': job.id, 'name': job.name, 'status': job.status, 'model': target.get('model', ''), 'type': (target.get('items') or [''])[0], 'protocol': target.get('protocol', ''), 'questionCount': job.settings.get('questionCount'), 'createdAt': job.created_at.isoformat(), 'startedAt': job.started_at.isoformat() if job.started_at else None, 'completed': job.completed, 'total': job.total, 'finishedAt': job.finished_at.isoformat() if job.finished_at else None, 'error': job.error, 'progress': job.settings.get('_progress', {}), 'reports': [dict(id=r.id, model=r.model, type=r.test_type, score=r.score, status=r.status, date=r.created_at.isoformat(), evidence=r.evidence) for r in reports]}


@router.get('/reports/{id}/')
def own_report(id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    from .report_links import report_station
    row = db.get(Report, id)
    if not row or row.owner_id != user.id: raise HTTPException(404, '报告不存在')
    return dict(id=row.id, model=row.model, type=row.test_type, score=row.score, status=row.status, date=row.created_at.isoformat(), evidence={k: v for k, v in row.evidence.items() if not k.startswith('_')}, station=report_station(db, row))


@router.post('/reports/{id}/share/')
def share_report(id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    row = db.scalar(select(Report).where(Report.id == id, Report.owner_id == user.id).with_for_update())
    if not row: raise HTTPException(404, '报告不存在')
    if not row.evidence.get('success') or row.status in ['已拒绝', '已驳回', '已隐藏', '已删除']:
        raise HTTPException(409, '当前报告没有可分享的有效结果，或已停止公开')
    if not row.share_token: row.share_token = secrets.token_urlsafe(24)
    db.commit()
    return {'url': '/tools/api-check/reports/' + row.id + '/?token=' + row.share_token}


@router.post('/executions/{id}/cancel/')
def cancel_own(id: str, user: User = Depends(require_user), db: Session = Depends(get_db)):
    job = db.scalar(select(Execution).where(Execution.id == id, Execution.owner_id == user.id).with_for_update())
    if not job: raise HTTPException(404, '任务不存在')
    if job.status not in ['queued', 'running']: raise HTTPException(409, '此任务已结束')
    if job.status == 'queued': job.finished_at = now()
    job.status = 'cancelled'
    job.settings = {k: v for k, v in job.settings.items() if k not in ['ephemeralSecret', 'baseUrl']}
    db.commit()
    return {'ok': True}
