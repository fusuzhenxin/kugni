"""Bounded SSE reception, including silent reasoning, progress and cancellation."""
import asyncio
from contextlib import suppress
import json
import re
import time

import httpx

from .probe_limits import DEFAULT_TIMEOUT, POLL_SECONDS, PROGRESS_SECONDS, ProbeCancelled


def stream_model(base, secret, protocol, model, timeout=DEFAULT_TIMEOUT, prompt=None, max_tokens=256,
                 *, text_limit=60000, progress=None, cancelled=None):
    # Workers call this adapter in their own threads. Cancelling the async reader
    # also closes the socket while waiting for headers or the first token.
    return asyncio.run(_stream_model(base, secret, protocol, model, timeout, prompt, max_tokens,
                                    text_limit, progress, cancelled))


async def _stream_model(base, secret, protocol, model, timeout, prompt, max_tokens,
                        text_limit, progress, cancelled):
    from .probe_protocols import build_request, normalize_reply
    from .testing import validate_target
    from .output_limits import resolve_budget
    max_tokens, limit_source = resolve_budget(base, secret, protocol, model, max_tokens)
    prompt = prompt or '请用约100个字介绍如何选择可靠的API服务。直接输出正文。'
    url, headers, body = build_request(base, secret, protocol, model, {'prompt': prompt, 'max_tokens': max_tokens})
    if protocol == 'Google Gemini':
        url = url.replace(':generateContent', ':streamGenerateContent')
    else:
        body['stream'] = True
        if protocol == 'OpenAI Chat Completions': body['stream_options'] = {'include_usage': True}
    # Pin the validated public IP, preserving original Host and TLS SNI. Never
    # follow redirects or inherit environment proxies with private credentials.
    parsed, ip = validate_target(url)
    target = httpx.URL(url).copy_with(host=ip)
    if protocol == 'Google Gemini': target = target.copy_with(query=b'alt=sse')
    headers['Host'] = parsed.hostname + (':' + str(parsed.port) if parsed.port else '')
    started = time.perf_counter()
    state = {'phase': 'connecting', 'elapsedMs': 0, 'receivedChars': 0, 'textChunks': 0,
             'streamed': False, 'timeoutSeconds': timeout}
    first = last = None
    chunks, text, size, finished, usage = 0, '', 0, False, {}
    reported, response_id, finish_reason = '', '', ''

    def notify():
        state['elapsedMs'] = round((time.perf_counter() - started) * 1000)
        if progress: progress(dict(state))

    async def receive():
        nonlocal first, last, chunks, text, size, finished, reported, response_id, finish_reason
        limits = httpx.Timeout(timeout, connect=min(30, timeout), write=min(60, timeout), pool=min(30, timeout))
        async with httpx.AsyncClient(timeout=limits, follow_redirects=False, trust_env=False) as client:
            async with client.stream('POST', target, json=body, headers=headers,
                                     extensions={'sni_hostname': parsed.hostname}) as response:
                if response.is_error:
                    error_body = bytearray()
                    async for part in response.aiter_bytes():
                        error_body.extend(part[:max(0, 64000 - len(error_body))])
                        if len(error_body) >= 64000: break
                    # Capability checks inspect unsupported-parameter errors.
                    # Keep a bounded body available on the HTTPStatusError.
                    error = httpx.Response(response.status_code, headers=response.headers,
                                           content=bytes(error_body), request=response.request)
                    if protocol == 'Anthropic Messages' and max_tokens is None and response.status_code in [400, 422]:
                        message = error_body.decode('utf-8', errors='replace').lower()
                        if 'max_tokens' in message and re.search(r'required|missing|must.{0,20}(?:provide|set)|valid integer|必填|缺少|不能为空', message):
                            from .output_limits import OutputLimitUnavailable
                            raise OutputLimitUnavailable()
                    error.raise_for_status()
                response.raise_for_status()
                state['phase'] = 'waiting_first_text'
                if 'text/event-stream' not in response.headers.get('content-type', ''):
                    raw = bytearray()
                    async for part in response.aiter_bytes():
                        raw.extend(part)
                        if len(raw) > 2_000_000: raise ValueError('接口响应超过 2 MB 限制')
                    reply = normalize_reply(json.loads(raw), protocol, text_limit=text_limit + 1)
                    if len(reply['text']) > text_limit: raise ValueError('模型输出超过本次测试的长度限制')
                    return {**reply, 'streamed': False, 'outputTokenLimit': max_tokens, 'outputLimitSource': limit_source, 'elapsedMs': round((time.perf_counter() - started) * 1000),
                            'ttftMs': None, 'tokensPerSecond': None, 'textChunks': 0,
                            'measurement': '已请求流式响应，但接口返回普通 JSON，未测得流式指标。'}
                state['streamed'] = True

                def consume(payload):
                    nonlocal first, last, chunks, text, finished, reported, response_id, finish_reason
                    if payload == '[DONE]': return True
                    data = json.loads(payload)
                    if data.get('error') or data.get('type') in ['error', 'response.failed', 'response.incomplete']:
                        raise ValueError('上游返回流式错误或未完成响应')
                    delta = ''
                    if protocol == 'Anthropic Messages':
                        kind = data.get('type')
                        if kind == 'message_start':
                            message = data.get('message', {})
                            reported, response_id = message.get('model', ''), message.get('id', '')
                            usage.update(message.get('usage') or {})
                        if kind == 'content_block_delta': delta = data.get('delta', {}).get('text', '')
                        if kind == 'message_delta':
                            usage.update(data.get('usage') or {})
                            finish_reason = data.get('delta', {}).get('stop_reason') or finish_reason
                        finished |= kind == 'message_stop'
                    elif protocol == 'Google Gemini':
                        for candidate in data.get('candidates', []):
                            delta += ''.join(p.get('text', '') for p in candidate.get('content', {}).get('parts', []) if not p.get('thought'))
                            finish_reason = candidate.get('finishReason') or finish_reason
                            finished |= bool(candidate.get('finishReason'))
                        usage.update(data.get('usageMetadata') or {})
                        reported, response_id = data.get('modelVersion', reported), data.get('responseId', response_id)
                    elif protocol == 'OpenAI Responses':
                        kind = data.get('type', '')
                        if kind == 'response.output_text.delta': delta = data.get('delta', '')
                        result = data.get('response') or {}
                        reported, response_id = result.get('model', reported), result.get('id', response_id)
                        if kind == 'response.completed':
                            usage.update(result.get('usage') or {})
                            finish_reason, finished = 'completed', True
                    else:
                        for choice in data.get('choices', []):
                            delta += choice.get('delta', {}).get('content') or ''
                            finish_reason = choice.get('finish_reason') or finish_reason
                            finished |= bool(choice.get('finish_reason'))
                        usage.update(data.get('usage') or {})
                        reported, response_id = data.get('model', reported), data.get('id', response_id)
                    if delta:
                        arrived = (time.perf_counter() - started) * 1000
                        first = arrived if first is None else first
                        last, chunks = arrived, chunks + 1
                        if len(text) + len(delta) > text_limit: raise ValueError('模型输出超过本次测试的长度限制')
                        text += delta
                        state.update(phase='receiving', receivedChars=len(text), textChunks=chunks)
                    return False

                event, done = [], False
                async for line in response.aiter_lines():
                    size += len(line.encode())
                    if size > 2_000_000: raise ValueError('接口响应超过 2 MB 限制')
                    if line:
                        if line.startswith('data:'): event.append(line[5:].lstrip())
                        continue
                    if event:
                        done = consume('\n'.join(event))
                        event = []
                    if done: break
                    # Chat may send usage after finish_reason; wait for DONE/EOF.
                    if finished and protocol in ['Anthropic Messages', 'OpenAI Responses']: break
                if event: consume('\n'.join(event))
        if finish_reason.lower() in ['length', 'max_tokens', 'max_output_tokens']:
            raise ValueError('模型输出达到 token 上限，结果未完整生成')
        if not text or not finished: raise ValueError('流式连接在完整结果返回前结束')
        elapsed = round((time.perf_counter() - started) * 1000)
        output = usage.get('output_tokens', usage.get('completion_tokens', usage.get('candidatesTokenCount')))
        span = last - first if last is not None and first is not None else 0
        speed = round(output / (span / 1000), 2) if isinstance(output, (int, float)) and output > 0 and span > 0 and chunks > 1 else None
        return {'text': text, 'reportedModel': reported, 'responseId': response_id, 'streamed': True,
                'outputTokenLimit': max_tokens, 'outputLimitSource': limit_source,
                'elapsedMs': elapsed, 'ttftMs': round(first), 'textChunks': chunks, 'finishReason': finish_reason,
                'generationMs': round(span), 'outputTokens': output, 'tokensPerSecond': speed,
                'usage': {k: v for k, v in usage.items() if type(v) in [int, float]},
                'measurement': 'TTFT 从发起请求至首个文本片段；速度为服务商报告输出 tokens / 首末文本片段间隔，含分块与网络影响。无 token 用量或仅一块文本时不估算速度。'}

    task = None
    try:
        if cancelled and cancelled(): raise ProbeCancelled('检测已取消')
        notify()
        task = asyncio.create_task(receive())
        last_progress = started
        while True:
            remaining = timeout - (time.perf_counter() - started)
            if remaining <= 0: raise httpx.ReadTimeout('request deadline exceeded')
            done, _ = await asyncio.wait([task], timeout=min(POLL_SECONDS, remaining))
            if cancelled and cancelled(): raise ProbeCancelled('检测已取消')
            if done: return task.result()
            if time.perf_counter() - last_progress >= PROGRESS_SECONDS:
                notify()
                last_progress = time.perf_counter()
    except (httpx.HTTPError, ValueError) as exc:
        state['elapsedMs'] = round((time.perf_counter() - started) * 1000)
        for key in ['phase', 'elapsedMs', 'timeoutSeconds', 'receivedChars']: setattr(exc, key, state[key])
        raise
    finally:
        if task:
            if not task.done(): task.cancel()
            with suppress(asyncio.CancelledError, httpx.HTTPError, ValueError): await task
