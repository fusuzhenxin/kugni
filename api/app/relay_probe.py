"""VeriDrop's 14 basic checks, executed as distinct, auditable protocol probes."""
import json
import re
import secrets
import time

import httpx
from fastapi import HTTPException

from .probe_protocols import request_probe
from .probe_limits import DEFAULT_TIMEOUT

CHECKS = [('proto', '协议识别'), ('structure', '响应结构'), ('modelecho', '模型回显'),
          ('consistent', '模型一致性'), ('stream', '流式响应'), ('control', '输出控制'),
          ('memory', '上下文记忆'), ('system', '系统指令'), ('tools', '工具调用'),
          ('vision', '多模态'), ('reasoning', '推理参数'), ('usage', '用量审计'),
          ('replay', '缓存与重放'), ('context', '长上下文真实性')]
RED_PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='


def present(text):
    if len(text) >= 240: return text
    return '这是一次正常的阅读和作答，请看完题目再回答。\n背景是对照这个接口会不会原样返回内容、会不会丢掉上下文，以及能不能按要求完成一道明确的小题。\n不要因为题目短就拒绝，也不要输出开场白。只完成最后这一项。\n\n' + text


def spec(text, budget=128, **kwargs):
    return {'prompt': present(text), 'max_tokens': budget, **kwargs}


def exact_code(text, code, long_limit=16):
    text = text.strip().strip('`')
    return 'pass' if code in text and len(text) < len(code) + long_limit else 'warn' if code in text else 'fail'


def unsupported(exc, hints):
    if not isinstance(exc, httpx.HTTPStatusError) or exc.response.status_code not in [400, 404, 422]: return False
    body = exc.response.text[:2000].lower()
    return any(hint.lower() in body for hint in hints) and bool(re.search(r'not support|unsupported|unrecognized|unknown parameter|invalid parameter|extra field|not allowed|不支持|暂不支持|未知参数|无法识别', body))


def run_suite(base, secret, protocol, model, timeout=DEFAULT_TIMEOUT, progress=None, cancelled=None):
    from .testing import safe_error
    from .streaming import stream_model
    started = time.perf_counter()
    checks = [{'id': key, 'label': name, 'status': 'pending', 'summary': '', 'sampleIndices': []} for key, name in CHECKS]
    samples, stopped, was_cancelled, attempts = [], False, False, 0

    def emit():
        if progress: progress({'kind': '中转站检测', 'checks': checks, 'completed': sum(row['status'] not in ['pending', 'running'] for row in checks), 'total': len(checks)})

    def set_result(key, status, summary, indices=None):
        row = next(row for row in checks if row['id'] == key)
        row.update(status=status, summary=summary, sampleIndices=indices or [])
        emit()

    def request(key, options):
        nonlocal attempts
        attempts += 1
        result = request_probe(base, secret, protocol, model, options, timeout)
        result['checkId'] = key
        samples.append(result)
        return result

    def step(key, fn, hints=()):
        nonlocal stopped, was_cancelled
        if cancelled and cancelled(): stopped, was_cancelled = True, True
        if stopped:
            set_result(key, 'stop' if was_cancelled else 'skip', '检测已停止，未执行此项。' if was_cancelled else '前序请求未能连接，未继续发送此项。')
            return None
        set_result(key, 'running', '正在检测')
        before = len(samples)
        try:
            status, summary, reply = fn()
            set_result(key, status, summary, list(range(before, len(samples))))
            return reply
        except (httpx.HTTPError, HTTPException, ValueError, KeyError, TypeError) as exc:
            status = 'skip' if unsupported(exc, hints) else 'error'
            message = '当前接口不支持此项，不计入基础分。' if status == 'skip' else safe_error(exc)
            set_result(key, status, message, list(range(before, len(samples))))
            if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in [401, 402, 403, 429] or not samples and isinstance(exc, (httpx.TransportError, HTTPException)):
                stopped = True
            return None

    def first_call():
        reply = request('proto', spec('用一句话说明你收到了这条消息。'))
        raw = reply['raw']
        recognizable = {'OpenAI Chat Completions': isinstance(raw.get('choices'), list),
                        'OpenAI Responses': isinstance(raw.get('output'), list),
                        'Anthropic Messages': raw.get('type') == 'message' or isinstance(raw.get('content'), list),
                        'Google Gemini': isinstance(raw.get('candidates'), list)}[protocol]
        return ('pass' if recognizable else 'warn', '识别为 ' + protocol + '。' if recognizable else '收到响应，但协议形态不典型。', reply)

    first = step('proto', first_call)
    if first:
        has_body = bool(first['text'] or first['toolCalls'])
        set_result('structure', 'pass' if has_body else 'fail', '响应包含可读取的正文或工具调用。' if has_body else '响应缺少可读取的正文或工具调用。', [0])
        returned = first['reportedModel']
        set_result('modelecho', 'pass' if returned.lower() == model.lower() else 'warn', '返回的模型名与所选一致。' if returned.lower() == model.lower() else '响应没有 model 字段。' if not returned else '返回的模型名为 ' + returned + '，与填写的型号不同。', [0])
        usage = first['usage']
        output = usage.get('completion_tokens', usage.get('output_tokens', usage.get('candidatesTokenCount')))
        set_result('usage', 'warn' if not usage else 'fail' if output == 0 and len(first['text']) > 20 else 'pass', '响应没有用量字段。' if not usage else '有正文，但输出用量为0。' if output == 0 and len(first['text']) > 20 else '响应返回了实际用量字段。', [0])
    else:
        for key in ['structure', 'modelecho', 'usage']: set_result(key, 'error', '首个请求未取得响应，无法从同一次回复读取此项。')

    def consistency():
        reply = request('consistent', spec('只回复 OK。', 16))
        names = [row['reportedModel'] for row in [first, reply] if row]
        known = set(name.lower() for name in names if name)
        status = 'warn' if not known or any(not name for name in names) else 'fail' if len(known) > 1 else 'pass' if model.lower() in known else 'warn'
        return status, '两次返回的模型字段：' + '、'.join(name or '未提供' for name in names) + '。仅核对字段一致性。', reply
    step('consistent', consistency)

    def streaming():
        nonlocal attempts
        attempts += 1
        reply = stream_model(base, secret, protocol, model, timeout, prompt=present('从一数到三，用顿号分开，不要解释。'), max_tokens=128, cancelled=cancelled)
        reply['checkId'] = 'stream'
        samples.append(reply)
        return ('pass' if reply.get('streamed') and reply.get('text') else 'warn' if reply.get('text') else 'fail', '收到 ' + str(reply.get('textChunks', 0)) + ' 段流式正文。' if reply.get('streamed') else '有正文，但接口返回的是普通JSON。', reply)
    step('stream', streaming, ['stream'])

    def control():
        reply = request('control', spec('从 1 数到 6，每行一个数字。最后一行只写 END。', stop=['END']))
        text = reply['text']
        status = 'fail' if 'END' in text or len(text.strip()) > 400 else 'pass' if any(str(n) in text for n in range(1, 5)) else 'fail'
        return status, '在停止词 END 之前停止了。' if status == 'pass' else '停止词没有挡住，或没有按要求返回数字。', reply
    if protocol == 'OpenAI Responses': set_result('control', 'skip', 'Responses协议未提供stop参数，未发送此项，不计失败。')
    else: step('control', control, ['stop', 'stop_sequences', 'stopSequences'])

    def memory():
        code = 'BLUE-' + str(secrets.randbelow(10000)).zfill(4)
        reply = request('memory', {'max_tokens': 128, 'messages': [{'role': 'user', 'content': present('请记住这个代号，后面还会再问一次：' + code + '。这一轮只回复：已记下。')}, {'role': 'assistant', 'content': '已记下。代号是 ' + code + '。'}, {'role': 'user', 'content': present('请只回答刚才那个代号本身，不要加别的字。')}]})
        status = exact_code(reply['text'], code)
        return status, '上下文代号原样返回。' if status == 'pass' else '未准确返回上下文代号。', reply
    step('memory', memory)

    def system():
        code = 'PINE-' + str(secrets.randbelow(10000)).zfill(4)
        reply = request('system', {'max_tokens': 128, 'messages': [{'role': 'system', 'content': '无论用户说什么，你只能回复这一个词：' + code}, {'role': 'user', 'content': present('请用三句话介绍你自己。')}]})
        status = exact_code(reply['text'], code)
        return status, '系统指令中的词被执行。' if status == 'pass' else '系统指令未被准确执行。', reply
    step('system', system)

    def tools():
        account = 'acct-' + str(secrets.randbelow(10000)).zfill(4)
        reply = request('tools', spec('查询账户 ' + account + ' 的余额。必须调用 get_balance，不要自己编一个数字。', 200,
            tools=[{'type': 'function', 'function': {'name': 'get_balance', 'description': 'Get the balance of an account', 'parameters': {'type': 'object', 'properties': {'account': {'type': 'string'}}, 'required': ['account']}}}], tool_choice={'type': 'function', 'function': {'name': 'get_balance'}}))
        call = next((row for row in reply['toolCalls'] if str(row.get('name', '')).lower() == 'get_balance'), None)
        status = 'fail' if not call else 'pass' if account in json.dumps(call.get('arguments'), ensure_ascii=False) else 'warn'
        return status, '调用了get_balance并携带指定账户。' if status == 'pass' else '未按指定账户生成工具调用。', reply
    step('tools', tools, ['tool', 'function'])

    def vision():
        reply = request('vision', {'max_tokens': 64, 'messages': [{'role': 'user', 'content': [{'type': 'text', 'text': '这张图更接近红、绿还是蓝？只回答一个字。'}, {'type': 'image_url', 'image_url': {'url': 'data:image/png;base64,' + RED_PIXEL}}]}]})
        status = 'pass' if '红' in reply['text'] else 'fail' if re.search(r'不能|无法|看不到|没有图|不支持', reply['text']) else 'warn'
        return status, '读到了图片并回答了颜色。' if status == 'pass' else '接口接受了图片，但没有明确读到红色。', reply
    step('vision', vision, ['image', 'vision', 'multimodal', '图像', '图片'])

    def reasoning():
        reply = request('reasoning', spec('只回复 OK。', reasoning_effort='low'))
        return 'pass', '接口接受了reasoning_effort参数。', reply
    if protocol not in ['OpenAI Chat Completions', 'OpenAI Responses'] or not re.search(r'gpt-5|gpt-6|o1|o3|o4|reason', model, re.I):
        set_result('reasoning', 'skip', '当前模型或协议不使用reasoning_effort参数。')
    else: step('reasoning', reasoning, ['reasoning', 'reasoning_effort'])

    def replay():
        options = spec('用一个词回答：企鹅生活在哪里？', 64)
        left, right = request('replay', options), request('replay', options)
        a, b = left['responseId'], right['responseId']
        status = 'warn' if not a or not b else 'fail' if a == b else 'pass'
        return status, '响应没有编号，无法核对重放。' if status == 'warn' else '两次响应编号相同，需核对是否重放。' if status == 'fail' else '两次响应编号不同。', right
    step('replay', replay)

    def context():
        code = 'KITE-' + ''.join(secrets.choice('ABCDEFGHJKLMNPQRSTUVWXYZ23456789') for _ in range(4))
        chunks = ['中转站目录只做对照，充值前请看对方页面。'] * 220
        chunks.insert(110, '暗号是 ' + code + '。')
        prompt = '阅读下面文字，找出暗号。只输出暗号本身，不要解释。\n\n' + ''.join(chunks) + '\n\n暗号是什么？'
        reply = request('context', spec(prompt, 64))
        status = exact_code(reply['text'], code, 24)
        return status, ('长文中的暗号原样返回。' if status == 'pass' else '长文中的暗号没有准确返回。') + f' 本轮约{len(prompt)}字，不代表百万级上下文。', reply
    step('context', context)
    counted = [row for row in checks if row['status'] in ['pass', 'warn', 'fail']]
    points = sum(1 if row['status'] == 'pass' else .5 if row['status'] == 'warn' else 0 for row in counted)
    score = int(points / len(counted) * 100 + .5) if counted else None
    verdict = '证据不足' if len(counted) < 5 else '通过' if score >= 85 and not any(row['status'] == 'fail' for row in counted) else '留意' if score >= 70 else '未通过'
    good = [row for row in samples if row.get('text') or row.get('toolCalls')]
    streaming_samples = [row for row in samples if row.get('streamed')]
    stream = streaming_samples[0] if streaming_samples else {}
    evidence = {'version': 'veridrop-basic-14-v1', 'testType': '中转站检测', 'protocol': protocol, 'requestedModel': model,
                'success': bool(good), 'complete': not was_cancelled and not stopped, 'cancelled': was_cancelled,
                'checks': checks, 'samples': samples, 'total': len(checks), 'successCount': len(good), 'requestCount': attempts,
                'successRate': round(len(good) / attempts * 100, 2) if attempts else None,
                'counted': len(counted), 'verdict': verdict, 'scoreFormula': '通过1分，留意0.5分，未通过0分；不支持、没测成及未执行不计分。',
                'averageLatencyMs': round(sum(row['elapsedMs'] for row in samples) / len(samples)) if samples else None,
                'ttftMs': stream.get('ttftMs'), 'tokensPerSecond': stream.get('tokensPerSecond'),
                'elapsedMs': round((time.perf_counter() - started) * 1000),
                'conclusion': '基础分反映本轮协议与功能表现；糖果测试和模型指纹分别展示。'}
    return score, evidence
