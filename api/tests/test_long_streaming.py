"""Exercise long/silent streams without paid model calls or 30-minute sleeps."""
import asyncio
import json
import time
from types import SimpleNamespace
from urllib.parse import urlparse

import httpx
import pytest
from fastapi import HTTPException

from app import streaming
from app.probe_limits import DEFAULT_TIMEOUT, ProbeCancelled
from app.streaming import stream_model
from app.testing import safe_error, validate_plan


def event(data, final=True):
    return ('data: ' + json.dumps(data, ensure_ascii=False) + ('\n\n' if final else '')).encode()


def transport(monkeypatch, pieces, *, pause=0, header_pause=0):
    """An async byte stream that proves cancellation closes pending reads."""
    state = {'requests': [], 'closed': False, 'headersCancelled': False}
    class Body(httpx.AsyncByteStream):
        async def __aiter__(self):
            for part in pieces:
                if pause: await asyncio.sleep(pause)
                yield part
        async def aclose(self): state['closed'] = True
    async def respond(request):
        state['requests'].append(request)
        try:
            if header_pause: await asyncio.sleep(header_pause)
        finally:
            if header_pause: state['headersCancelled'] = True
        return httpx.Response(200, headers={'content-type': 'text/event-stream'}, stream=Body())
    real_client = httpx.AsyncClient
    monkeypatch.setattr(streaming.httpx, 'AsyncClient', lambda **kw: real_client(transport=httpx.MockTransport(respond), **kw))
    monkeypatch.setattr('app.testing.validate_target', lambda url: (urlparse(url), '93.184.216.34'))
    monkeypatch.setattr(streaming, 'POLL_SECONDS', .005)
    monkeypatch.setattr(streaming, 'PROGRESS_SECONDS', .01)
    return state


def call(**kwargs):
    return stream_model('https://provider.example/v1', 'isolated-test-key', 'OpenAI Chat Completions', 'gpt-6-test', **kwargs)


def test_full_svg_stream_preserved_and_last_event_without_blank_line(monkeypatch):
    svg = '<svg>' + 'x' * 25000 + '</svg>'
    parts = [event({'choices': [{'delta': {'content': svg[:12000]}}]}),
             event({'choices': [{'delta': {'content': svg[12000:]}, 'finish_reason': 'stop'}],
                    'usage': {'completion_tokens': 9000}}, final=False)]
    state = transport(monkeypatch, parts)
    reply = call(text_limit=120000, max_tokens=10000)
    assert reply['text'] == svg and reply['streamed'] and reply['textChunks'] == 2
    req = state['requests'][0]
    body = json.loads(req.content)
    assert body['stream'] and body['max_completion_tokens'] == 10000
    assert req.headers['host'] == 'provider.example' and req.url.host == '93.184.216.34'
    assert req.extensions['sni_hostname'] == 'provider.example'
    assert req.extensions['timeout']['read'] == 3600
    assert state['closed']


def test_simulated_32_minute_generation_still_completes(monkeypatch):
    parts = [event({'choices': [{'delta': {'content': '完整输出'}, 'finish_reason': 'stop'}]})]
    transport(monkeypatch, parts, pause=.025)
    real_clock = time.perf_counter
    offset = [0]
    def progress(value):
        # Move only the application's elapsed clock; asyncio scheduling stays real.
        if value['phase'] == 'connecting': offset[0] = 1920
    monkeypatch.setattr(streaming, 'time', SimpleNamespace(perf_counter=lambda: real_clock() + offset[0]))
    reply = call(timeout=3600, progress=progress)
    assert reply['elapsedMs'] >= 1920000 and reply['text'] == '完整输出'


@pytest.mark.parametrize('before_headers', [False, True])
def test_cancel_during_silent_wait_closes_request(monkeypatch, before_headers):
    state = transport(monkeypatch, [b': heartbeat\n\n'], pause=1 if not before_headers else 0,
                      header_pause=1 if before_headers else 0)
    snapshots, started = [], time.perf_counter()
    with pytest.raises(ProbeCancelled) as exc:
        call(timeout=3600, progress=snapshots.append, cancelled=lambda: time.perf_counter() - started > .08)
    assert time.perf_counter() - started < .5
    assert len(snapshots) >= 2
    assert exc.value.elapsedMs >= 70 and exc.value.receivedChars == 0
    assert state['closed'] or state['headersCancelled']


def test_silent_deadline_is_bounded_and_failure_has_phase_and_elapsed(monkeypatch):
    state = transport(monkeypatch, [b': heartbeat\n\n'], pause=1)
    with pytest.raises(httpx.TimeoutException) as exc: call(timeout=.08)
    assert exc.value.phase == 'waiting_first_text' and exc.value.elapsedMs >= 70
    assert '等待首段输出' in safe_error(exc.value)
    assert state['closed']


@pytest.mark.parametrize('ending', ['length', None])
def test_truncated_stream_is_not_counted_as_complete(monkeypatch, ending):
    transport(monkeypatch, [event({'choices': [{'delta': {'content': '<svg>'}, 'finish_reason': ending}]}), b'data: [DONE]\n\n'])
    with pytest.raises(ValueError): call()


def test_response_limit_fails_instead_of_silently_truncating(monkeypatch):
    transport(monkeypatch, [event({'choices': [{'delta': {'content': 'a' * 20}, 'finish_reason': 'stop'}]})])
    with pytest.raises(ValueError, match='长度限制'): call(text_limit=10)


def test_plan_accepts_long_wait_defaults_and_preserves_custom_budget():
    protocol = 'OpenAI Chat Completions'
    key = SimpleNamespace(module='test-keys', status='启用', data={'station': 's', 'protocols': [protocol], 'discoveredModels': [{'protocol': protocol, 'id': 'gpt-test'}]})
    db = SimpleNamespace(get=lambda *args: key)
    data = {'station': 's', 'bindings': [{'keyId': 'k', 'protocol': protocol, 'models': ['gpt-test']}], 'items': ['鹈鹕测试']}
    assert validate_plan(db, dict(data))['timeout'] == DEFAULT_TIMEOUT == 3600
    for timeout in [1200, 3600, 7200]: assert validate_plan(db, {**data, 'timeout': timeout})['timeout'] == timeout
    with pytest.raises(HTTPException): validate_plan(db, {**data, 'timeout': 7201})


def test_pelican_retries_transient_error_and_records_actual_attempts(monkeypatch):
    from app.pelican_probe import run_pelican
    calls = []
    def request(*args, **kwargs):
        calls.append(kwargs)
        if len(calls) == 1: raise httpx.ReadTimeout('fixture timeout')
        return {'text': '<svg xmlns="http://www.w3.org/2000/svg"><text>pelican</text></svg>', 'streamed': True, 'usage': {}, 'elapsedMs': 1}
    monkeypatch.setattr('app.pelican_probe.request_probe', request)
    _, evidence = run_pelican('https://example.com', 'fixture', 'OpenAI Chat Completions', 'gpt-test', retries=1)
    assert evidence['success'] and evidence['requestCount'] == 2 and evidence['streamed']
    assert len(evidence['attempts']) == 1 and all(c['stream'] for c in calls)


def test_cancel_does_not_retry_a_paid_generation(monkeypatch):
    from app.pelican_probe import run_pelican
    calls = []
    def request(*args, **kwargs):
        calls.append(True)
        raise ProbeCancelled('检测已取消')
    monkeypatch.setattr('app.pelican_probe.request_probe', request)
    _, evidence = run_pelican('https://example.com', 'fixture', 'OpenAI Chat Completions', 'gpt-test', retries=3)
    assert evidence['cancelled'] and evidence['requestCount'] == 1 and len(calls) == 1


def test_worker_heartbeat_keeps_silent_long_job_running(monkeypatch):
    from datetime import timedelta
    from app.db import SessionLocal
    from app.models import Execution, now
    from app.worker import job_heartbeat, recover_stale
    monkeypatch.setattr('app.worker.PROGRESS_SECONDS', .02)
    with SessionLocal() as db:
        db.add(Execution(id='long-silent-job', name='silent', status='running', heartbeat_at=now() - timedelta(hours=2)))
        db.commit()
    with job_heartbeat('long-silent-job'):
        deadline = time.perf_counter() + 1
        while time.perf_counter() < deadline:
            with SessionLocal() as db:
                if db.get(Execution, 'long-silent-job').heartbeat_at > now() - timedelta(seconds=5): break
            time.sleep(.01)
        recover_stale()
        with SessionLocal() as db: assert db.get(Execution, 'long-silent-job').status == 'running'
