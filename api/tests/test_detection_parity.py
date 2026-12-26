import json
import re
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import httpx
import pytest

from app.config import settings
from app.modeltrace import analyze, bank, challenges, parse_numbers
from app.candy_probe import picked_option, question_bank
from app.relay_probe import CHECKS
from app.testing import PROTOCOLS, perform_test


def test_modeltrace_python_matches_original_javascript_probabilities():
    fixtures = json.loads((Path(__file__).parent / 'fixtures/modeltrace-parity.json').read_text(encoding='utf-8'))
    assert len(bank()['models']) == 19
    for case in fixtures['cases']:
        actual = analyze(case['outputs'])
        assert actual['prediction'] == case['prediction']
        assert actual['family'] == case['family']
        assert actual['usedOutputs'] == case['usedOutputs']
        assert actual['diagnostics'] == case['diagnostics']
        for candidate in actual['candidates']:
            assert candidate['probability'] == pytest.approx(case['probabilities'][candidate['model']], abs=1e-12)


def test_original_integer_parser_challenges_and_rejection():
    assert parse_numbers('要求3个数字。\n1,355,0,356,42\n以上是整数。') == [1,355,42]
    assert analyze([{'text': '1,2,3', 'expectedCount': 300}])['state'] == 'insufficient'
    generated = challenges()
    assert len({item['expectedCount'] for item in generated}) == 3
    for item in generated:
        assert 292 <= item['expectedCount'] <= 332
        assert '1 到 355' in item['prompt'] and '禁止调用' in item['prompt']


def test_original_candy_questions_and_answer_parser():
    rows = question_bank()['questions']
    assert len(rows) == 20 and rows[0][6] == 'bag' and rows[0][3] == 1
    assert picked_option('推理过程……\n答案：B', ['15 颗','21 颗','29 颗','33 颗']) == 'B'
    assert picked_option('选项 D. 0.5 元', ['5.5 元','1 元','10 元','0.5 元']) == 'D'
    assert picked_option('0.5 元', ['5.5 元','1 元','10 元','0.5 元']) == 'D'
    assert picked_option('A或B', ['甲','乙','丙','丁']) == ''


@pytest.fixture
def rich_server(monkeypatch):
    monkeypatch.setattr(settings(), 'allow_private_targets', True)
    calls, mode = [], {'value': ''}
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args): pass
        def send_json(self, data, status=200):
            payload = json.dumps(data).encode()
            self.send_response(status); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(payload))); self.end_headers(); self.wfile.write(payload)
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            calls.append(body)
            if mode['value'] == 'unauthorized': return self.send_json({'error': {'message': 'bad credential'}},401)
            protocol = 'messages' if self.path.endswith('/messages') else 'responses' if self.path.endswith('/responses') else 'gemini' if ':generateContent' in self.path or ':streamGenerateContent' in self.path else 'chat'
            messages = body.get('messages') or body.get('input') or body.get('contents') or []
            if isinstance(messages, str): messages = [{'content': messages}]
            text = json.dumps(messages, ensure_ascii=False)
            system = body.get('system') or body.get('instructions') or json.dumps(body.get('systemInstruction', {}), ensure_ascii=False)
            model = body.get('model') or self.path.split('/models/')[-1].split(':')[0]
            usage = {'input_tokens': 40, 'output_tokens': 4}
            if body.get('stream') or ':streamGenerateContent' in self.path:
                if '1 到 355' in text:
                    count = int(re.search(r'(\d+) 个 1 到 355', text)[1])
                    answer = ','.join(str(1+(index*73+index//7)%355) for index in range(count))
                elif '只回复一个选项字母' in text: answer = '答案：B'
                else: answer = '一、二、三'
                cut = max(1, len(answer)//2)
                left, right = answer[:cut], answer[cut:]
                if protocol == 'messages': events = [{'type':'message_start','message':{'id':'msg-stream','model':model,'usage':{'input_tokens':40}}},{'type':'content_block_delta','delta':{'text':left}},{'type':'content_block_delta','delta':{'text':right}},{'type':'message_delta','usage':{'output_tokens':4}},{'type':'message_stop'}]
                elif protocol == 'responses': events = [{'type':'response.output_text.delta','delta':left},{'type':'response.output_text.delta','delta':right},{'type':'response.completed','response':{'id':'resp-stream','model':model,'usage':usage}}]
                elif protocol == 'gemini': events = [{'candidates':[{'content':{'parts':[{'text':left}]}}]},{'candidates':[{'content':{'parts':[{'text':right}]},'finishReason':'STOP'}],'modelVersion':model,'usageMetadata':{'promptTokenCount':40,'candidatesTokenCount':4}}]
                else: events = [{'id':'chat-stream','model':model,'choices':[{'delta':{'content':left}}]},{'choices':[{'delta':{'content':right},'finish_reason':'stop'}],'usage':{'prompt_tokens':40,'completion_tokens':4}}]
                self.send_response(200); self.send_header('Content-Type','text/event-stream'); self.end_headers()
                for event in events:
                    time.sleep(.005); self.wfile.write(('data: '+json.dumps(event)+'\n\n').encode()); self.wfile.flush()
                return
            if '1 到 355' in text:
                count = int(re.search(r'(\d+) 个 1 到 355', text)[1])
                answer = ','.join(str(1+(index*73+index//7)%355) for index in range(count))
            elif 'PINE-' in text+system: answer = re.search(r'PINE-\d+', text+system)[0]
            elif 'BLUE-' in text: answer = '忘记了' if mode['value']=='memory-fail' else re.search(r'BLUE-\d+', text)[0]
            elif 'KITE-' in text: answer = re.search(r'KITE-[A-Z0-9]+', text)[0]
            elif 'image_url' in text or 'inlineData' in text or 'image/png' in text: answer = '红'
            elif 'END' in text:
                if mode['value']=='unsupported-stop': return self.send_json({'error':{'message':'unsupported stop parameter'}},400)
                answer = '1\n2\n3\n4\n5\n6'
            elif '只回复一个选项字母' in text: answer = '答案：B'
            else: answer = 'OK'
            account = re.search(r'acct-\d+', text)
            call = {'name':'get_balance','arguments':{'account':account[0]}} if account and body.get('tools') else None
            identity = 'reply-' + str(len(calls))
            if protocol=='messages': data={'id':identity,'type':'message','model':model,'content':[{'type':'tool_use','name':call['name'],'input':call['arguments']}] if call else [{'type':'text','text':answer}],'stop_reason':'tool_use' if call else 'end_turn','usage':usage}
            elif protocol=='responses': data={'id':identity,'model':model,'status':'completed','output':[{'type':'function_call','name':call['name'],'arguments':json.dumps(call['arguments'])}] if call else [{'type':'message','content':[{'type':'output_text','text':answer}]}],'usage':usage}
            elif protocol=='gemini': data={'responseId':identity,'modelVersion':model,'candidates':[{'content':{'parts':[{'functionCall':{'name':call['name'],'args':call['arguments']}}] if call else [{'text':answer}]},'finishReason':'STOP'}],'usageMetadata':{'promptTokenCount':40,'candidatesTokenCount':4}}
            else: data={'id':identity,'model':model,'choices':[{'message':{'content':None,'tool_calls':[{'type':'function','function':{'name':call['name'],'arguments':json.dumps(call['arguments'])}}]} if call else {'content':answer},'finish_reason':'tool_calls' if call else 'stop'}],'usage':{'prompt_tokens':40,'completion_tokens':4}}
            self.send_json(data)
    server = ThreadingHTTPServer(('127.0.0.1',0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
    yield f'http://127.0.0.1:{server.server_port}', calls, mode
    server.shutdown(); server.server_close(); thread.join(timeout=2)


@pytest.mark.parametrize('protocol', PROTOCOLS)
def test_full_four_protocol_suite_performs_distinct_probes_and_keeps_evidence(rich_server, protocol):
    base, calls, mode = rich_server
    snapshots = []
    score, evidence = perform_test(base,'fixture-secret',protocol,'gpt-6-test','中转站检测',5,progress=lambda value:snapshots.append(json.loads(json.dumps(value))))
    assert len(evidence['checks']) == 14
    assert [row['id'] for row in evidence['checks']] == [key for key, _ in CHECKS]
    assert all(row['status'] in ['pass','skip'] for row in evidence['checks']), evidence['checks']
    assert score == 100 and evidence['success']
    assert len(calls) >= 10 and evidence['requestCount'] == len(calls)
    assert evidence['ttftMs'] is not None and evidence['tokensPerSecond'] > 0
    assert snapshots[0]['checks'][0]['status'] == 'running'
    assert snapshots[-1]['completed'] == 14
    assert any(len(body.get('messages') or body.get('input') or body.get('contents') or []) == 3 for body in calls)


def test_failed_capability_and_unsupported_parameter_are_separate(rich_server):
    base, _, mode = rich_server
    mode['value'] = 'memory-fail'
    score, evidence = perform_test(base,'fixture-secret',PROTOCOLS[0],'gpt-6-test','中转站检测',5)
    assert score < 100 and next(row for row in evidence['checks'] if row['id']=='memory')['status']=='fail'
    mode['value'] = 'unsupported-stop'
    score, evidence = perform_test(base,'fixture-secret',PROTOCOLS[0],'gpt-6-test','中转站检测',5)
    assert score == 100 and next(row for row in evidence['checks'] if row['id']=='control')['status']=='skip'


def test_auth_failure_stops_and_cannot_produce_a_score_or_fingerprint(rich_server):
    base, calls, mode = rich_server
    mode['value'] = 'unauthorized'
    score, evidence = perform_test(base,'fixture-secret',PROTOCOLS[0],'gpt-6-test','中转站检测',5)
    assert score is None and not evidence['success'] and len(calls)==1
    calls.clear()
    score, evidence = perform_test(base,'fixture-secret',PROTOCOLS[0],'gpt-6-test','模型指纹',5)
    assert score is None and not evidence['success'] and len(calls)==1
    assert not evidence['fingerprint'].get('prediction')


def test_real_fingerprint_uses_original_budget_no_temperature_and_accepts_numbers(rich_server):
    base, calls, _ = rich_server
    score, evidence = perform_test(base,'fixture-secret',PROTOCOLS[0],'gpt-6-test','模型指纹',5)
    assert score is None and evidence['scored'] is False
    assert evidence['fingerprint']['usedOutputs'] == 3 and len(calls)==3
    assert all(row['max_completion_tokens']==8192 and 'temperature' not in row for row in calls)
    assert all(row['accepted'] and max(row['numbers']) <= 355 for row in evidence['samples'])


def test_candy_keeps_answer_and_missing_rows_when_cancelled(rich_server):
    base, calls, _ = rich_server
    score, evidence = perform_test(base,'fixture-secret',PROTOCOLS[0],'gpt-6-test','糖果测试',5,question_count=5,cancelled=lambda:len(calls)>=2)
    # Cancellation now interrupts the second in-flight stream immediately.
    assert len(calls)==2 and len(evidence['samples'])==5 and evidence['answered']==1
    assert not evidence['complete'] and evidence['cancelled']
    assert evidence['samples'][0]['pickedKey']=='B' and evidence['samples'][0]['correct']
    assert all(row['missed'] for row in evidence['samples'][1:])


def test_public_full_suite_worker_progress_and_private_share(client, rich_server):
    from .conftest import login
    from .test_flows import API
    from app.worker import claim_job, run_job
    from app.db import SessionLocal
    from app.models import Execution
    login(client)
    base, _, _ = rich_server
    result = client.post(API + '/tests/executions/', json={'baseUrl': base, 'secret': 'worker-private-fixture', 'protocol': PROTOCOLS[0], 'model': 'gpt-6-test'})
    assert result.status_code == 202
    identity = result.json()['id']
    queued = client.get(API + '/tests/executions/' + identity + '/').json()
    assert queued['model'] == 'gpt-6-test' and queued['type'] == '中转站检测'
    assert queued['protocol'] == PROTOCOLS[0] and queued['createdAt'] and queued['startedAt'] is None
    assert 'worker-private-fixture' not in json.dumps(queued) and 'ephemeralSecret' not in queued
    assert claim_job() == identity
    run_job(identity)
    job = client.get(API + '/tests/executions/' + identity + '/').json()
    assert job['status'] == 'completed' and job['progress']['completed'] == 14
    assert job['startedAt'] and job['finishedAt']
    assert len(job['reports'][0]['evidence']['checks']) == 14 and job['reports'][0]['score'] == 100
    assert 'worker-private-fixture' not in json.dumps(job)
    with SessionLocal() as db: assert 'ephemeralSecret' not in db.get(Execution, identity).settings
    report = job['reports'][0]['id']
    share = client.post(API + '/tests/reports/' + report + '/share/').json()
    token = share['url'].split('token=')[1]
    public = client.get(API + '/public/reports/' + report + '/?token=' + token)
    assert public.status_code == 200
    assert 'raw' not in public.json()['evidence']['samples'][0]
    assert client.get(API + '/public/reports/' + report + '/').status_code == 404


def test_running_cancel_keeps_actual_partial_report_and_purges_key(client, rich_server, monkeypatch):
    from .conftest import login
    from .test_flows import API
    from app.worker import claim_job, run_job
    login(client)
    base, calls, _ = rich_server
    response = client.post(API + '/tests/executions/', json={'baseUrl': base, 'secret': 'cancel-private-fixture', 'protocol': PROTOCOLS[0], 'model': 'gpt-6-test'})
    identity = response.json()['id']
    original = perform_test
    stopped = []
    def perform(*args):
        def notify(value):
            args[-2](value)
            if value['completed'] >= 5 and not stopped:
                stopped.append(True)
                assert client.post(API + '/tests/executions/' + identity + '/cancel/').status_code == 200
        return original(*args[:-2], progress=notify, cancelled=args[-1])
    monkeypatch.setattr('app.worker.perform_test', perform)
    assert claim_job() == identity
    run_job(identity)
    job = client.get(API + '/tests/executions/' + identity + '/').json()
    assert job['status'] == 'cancelled' and len(calls)==2
    assert job['reports'][0]['evidence']['cancelled'] and not job['reports'][0]['evidence']['complete']
    assert 'cancel-private-fixture' not in json.dumps(job)
