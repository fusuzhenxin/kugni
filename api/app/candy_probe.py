"""Versioned question snapshots and the multiple-choice answer parser."""
import json
import re
from functools import lru_cache
from pathlib import Path

import httpx
from fastapi import HTTPException

from .probe_protocols import request_probe
from .probe_limits import DEFAULT_TIMEOUT, ProbeCancelled, failure_details
from .test_content import current_snapshot, render_prompt, output_budget
from .output_limits import OutputLimitUnavailable


@lru_cache(maxsize=1)
def question_bank():
    return json.loads((Path(__file__).resolve().parents[2] / 'shared/candy-questions.json').read_text(encoding='utf-8'))


def picked_option(text, options):
    labeled = re.search(r'答案\s*[:：]\s*([A-D])', text, re.I)
    if labeled: return labeled[1].upper()
    lines = [line.strip() for line in text.strip().splitlines() if line.strip()]
    last = lines[-1] if lines else text.strip()
    head = re.fullmatch(r'(?:选项\s*)?([A-D])(?:\s*[.．、:：].*)?', last, re.I)
    if head and len(last) <= 48: return head[1].upper()
    compact = re.sub(r'\s', '', text)
    hits = [chr(65 + index) for index, value in enumerate(options) if re.sub(r'\s', '', value) and re.sub(r'\s', '', value) in compact]
    return hits[0] if len(hits) == 1 else ''


def run_candy(base, secret, protocol, model, count=10, timeout=DEFAULT_TIMEOUT, progress=None, cancelled=None, test_config=None):
    from .testing import safe_error
    data, rows, stopped, requested = current_snapshot('糖果测试', test_config), [], False, 0
    selected = data['questions'][:count or 10]
    if not selected:
        return None, {'version': data['version'], 'success': False, 'complete': False, 'requestCount': 0, 'error': '糖果测试暂无启用题目', 'samples': []}
    for index, question in enumerate(selected):
        options = [question['option' + c] for c in 'ABCD']
        title, prompt = question['name'], question['question']
        text = render_prompt(data['template']['promptTemplate'], {'question': prompt, 'options': '\n'.join(c + '. ' + question['option' + c] for c in 'ABCD')})
        row = {'id': question['id'], 'title': title, 'category': question['category'], 'prompt': prompt, 'options': options,
               'expected': question['correctAnswer'], 'explanation': question['explanation'], 'level': question.get('level'),
               'questionVersion': question['version'], 'requestPrompt': text, 'correct': False, 'answer': '', 'pickedKey': '', 'missed': True}
        row['outputTokenLimit'] = output_budget(data, question)
        if cancelled and cancelled(): stopped = True
        if not stopped:
            requested += 1
            if progress: progress({'kind': '糖果测试', 'current': index + 1, 'title': title, 'completed': len(rows), 'total': len(selected), 'correct': sum(item['correct'] for item in rows), 'question': {'title': title, 'prompt': prompt, 'options': options}})
            try:
                reply = request_probe(base, secret, protocol, model, {'prompt': text, 'max_tokens': output_budget(data, question)}, timeout,
                                      stream=True, progress=progress, cancelled=cancelled)
                picked = picked_option(reply['text'], options)
                row.update(answer=reply['text'], pickedKey=picked, correct=picked == row['expected'], missed=False,
                           elapsedMs=reply['elapsedMs'], usage=reply['usage'], reportedModel=reply['reportedModel'], streamed=reply.get('streamed', False),
                           appliedOutputTokenLimit=reply.get('outputTokenLimit'), outputLimitSource=reply.get('outputLimitSource'))
            except (httpx.HTTPError, HTTPException, ValueError, KeyError, TypeError) as exc:
                row.update(error=str(exc) if isinstance(exc, ProbeCancelled) else safe_error(exc), **failure_details(exc))
                if isinstance(exc, (ProbeCancelled, OutputLimitUnavailable)): stopped = True
                if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in [401, 402, 403, 429] or isinstance(exc, (httpx.TransportError, HTTPException)) and not isinstance(exc, httpx.TimeoutException): stopped = True
        else: row['error'] = '后续题目未继续执行。'
        rows.append(row)
        if progress: progress({'kind': '糖果测试', 'completed': len(rows), 'total': len(selected), 'correct': sum(item['correct'] for item in rows), 'answered': sum(not item['missed'] for item in rows)})
    correct = sum(row['correct'] for row in rows)
    answered = sum(not row['missed'] for row in rows)
    score = int(correct / len(selected) * 100 + .5) if answered else None
    return score, {'version': data['version'], 'protocol': protocol, 'requestedModel': model, 'testType': '糖果测试',
                   'success': answered > 0, 'complete': answered == len(selected), 'cancelled': bool(cancelled and cancelled()),
                   'correct': correct, 'total': len(selected), 'answered': answered, 'requestCount': requested,
                   'configuration': {k: data[k] for k in ['version', 'templateId', 'templateVersion']},
                   'samples': rows, 'formula': '答对题数 / 本轮所选题数 × 100；未完成题目单独标记。'}


def run_fingerprint(base, secret, protocol, model, timeout=DEFAULT_TIMEOUT, progress=None, cancelled=None, unlimited_output=False):
    from .modeltrace import analyze, challenges, parse_numbers
    from .testing import safe_error
    rows, outputs, stopped = [], [], False
    for index, challenge in enumerate(challenges()):
        if cancelled and cancelled(): break
        if stopped: break
        if progress: progress({'kind': '模型指纹', 'completed': index, 'total': 3, 'current': index + 1})
        row = {'expectedCount': challenge['expectedCount'], 'numbers': [], 'error': '', 'outputTokenLimit': None if unlimited_output else 8192}
        try:
            reply = request_probe(base, secret, protocol, model, {'prompt': challenge['prompt'], 'max_tokens': None if unlimited_output else 8192}, timeout,
                                  stream=True, progress=progress, cancelled=cancelled)
            numbers = parse_numbers(reply['text'])
            row.update(numbers=numbers, count=len(numbers), elapsedMs=reply['elapsedMs'], reportedModel=reply['reportedModel'], usage=reply['usage'], streamed=reply.get('streamed', False))
        except (httpx.HTTPError, HTTPException, ValueError, KeyError, TypeError) as exc:
            row.update(error=str(exc) if isinstance(exc, ProbeCancelled) else safe_error(exc), **failure_details(exc))
            if isinstance(exc, (ProbeCancelled, OutputLimitUnavailable)): stopped = True
            if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in [401, 402, 403, 404, 429] or isinstance(exc, (httpx.TransportError, HTTPException)) and not isinstance(exc, httpx.TimeoutException): stopped = True
        rows.append(row)
        outputs.append({'text': ','.join(map(str, row['numbers'])), 'expectedCount': row['expectedCount']})
        if progress: progress({'kind': '模型指纹', 'completed': len(rows), 'total': 3})
    match = analyze(outputs)
    for row, diagnostic in zip(rows, match['diagnostics']): row['accepted'] = diagnostic['accepted']
    return None, {'version': 'modeltrace-global-v1', 'testType': '模型指纹', 'protocol': protocol, 'requestedModel': model,
                  'success': match['usedOutputs'] > 0, 'complete': match['usedOutputs'] == 3, 'scored': False,
                  'cancelled': bool(cancelled and cancelled()), 'samples': rows, 'fingerprint': match, 'conclusion': match['conclusion'],
                  'total': 3, 'requestCount': len(rows)}
