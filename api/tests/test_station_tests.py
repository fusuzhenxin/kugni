import json
import re
from datetime import timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.models import Execution, Record, Report, now
from app.pelican_probe import run_pelican, sanitize_svg
from .conftest import login

API = '/api/v1/public'
MODEL = 'gpt-6.1-sol'


def fixtures():
    with SessionLocal() as db:
        station = db.scalar(select(Record).where(Record.module == 'stations', Record.status == '已收录'))
        job = Execution(name='model history fixture', settings={}, targets=[], total=1)
        db.add(job); db.flush()
        def add(identity, **values):
            args = dict(id=identity, execution_id=job.id, station_id=station.id, model=MODEL,
                        test_type='模型指纹', status='已通过', visibility='公开可见', created_at=now() - timedelta(minutes=10),
                        evidence={'success': True, 'group': 'standard', 'complete': True, 'samples': [{'raw': 'PRIVATE-RAW'}],
                                  '_executionTarget': {'keyId': 'PRIVATE-KEY'},
                                  'fingerprint': {'prediction': MODEL, 'probability': .96, 'usedOutputs': 3,
                                      'bank': {'models': 76}, 'candidates': [{'model': MODEL, 'probability': .96}]}})
            args.update(values);db.add(Report(**args))
        add('history-good')
        add('history-private', visibility='内部可见', created_at=now())
        add('history-review', status='待审核', created_at=now())
        add('history-hidden', status='已隐藏', created_at=now())
        add('history-other-model', model='gpt-6-sol', created_at=now() - timedelta(hours=1))
        add('history-other-group', evidence={'group': 'other', 'success': True}, created_at=now() - timedelta(hours=1))
        add('history-other-station', station_id=None)
        db.commit()
        return station.id, station.slug


def test_station_overview_and_history_use_only_exact_reviewed_public_cohorts(client):
    identity, slug = fixtures()
    listing = client.get(API + '/stations/?page_size=100').json()
    station = next(row for row in listing['items'] if row['id'] == identity)
    gpt = next(row for row in station['modelTests'] if row['family'] == 'GPT')
    assert gpt['model'] == MODEL and gpt['group'] == 'standard'
    assert gpt['fingerprint']['matched'] == gpt['fingerprint']['total'] == 1
    history = client.get(f'{API}/stations/{slug}/model-tests/', params={'model': MODEL, 'group': 'standard'}).json()
    assert [row['id'] for row in history['items']] == ['history-good']
    assert history['items'][0]['state'] == 'match'
    assert 'PRIVATE-' not in json.dumps([history, listing])
    assert 'share_token' not in json.dumps(history)
    assert client.get(f'{API}/stations/{slug}/model-tests/', params={'model': 'missing-model'}).status_code == 404
    assert client.get(f'{API}/stations/{slug}/model-tests/', params={'kind': 'bad'}).status_code == 422
    assert client.get(f'{API}/stations/{slug}/model-tests/', params={'page': 0}).status_code == 422
    with SessionLocal() as db:
        db.get(Report, 'history-good').status = '已驳回';db.commit()
    refreshed = client.get(f'{API}/stations/{slug}/model-tests/', params={'model': MODEL, 'group': 'standard'})
    assert refreshed.status_code == 404


def test_unknown_ids_partial_samples_and_candidates_are_not_claimed_consistent():
    from app.station_tests import fingerprint_state
    fp = {'prediction': MODEL, 'probability': .99, 'usedOutputs': 3}
    assert fingerprint_state(MODEL, fp, True) == 'match'
    assert fingerprint_state('gpt-custom-model', fp, True) == 'uncalibrated'
    assert fingerprint_state(MODEL, {**fp, 'usedOutputs': 1}, True) == 'insufficient'
    assert fingerprint_state(MODEL, {**fp, 'probability': .5}, True) == 'uncertain'
    assert fingerprint_state(MODEL, {**fp, 'prediction': 'claude-other'}, True) == 'different'
    assert fingerprint_state(MODEL, fp, False) == 'failed'


def test_pelican_probe_records_real_output_with_fresh_codes_and_no_score(monkeypatch):
    from app import pelican_probe
    prompts = []
    def reply(base, secret, protocol, model, spec, timeout, **kwargs):
        assert kwargs['stream'] is True
        prompts.append(spec['prompt'])
        code = re.search(r'校验码：([A-F0-9]+)', spec['prompt'])[1]
        return {'text': '<svg viewBox="0 0 800 600"><circle r="4"><animate attributeName="r" values="4;8;4" dur="1s" repeatCount="indefinite"/></circle><text>' + code + '</text></svg>', 'elapsedMs': 2345, 'usage': {'output_tokens': 30}}
    monkeypatch.setattr(pelican_probe, 'request_probe', reply)
    for _ in range(2):
        score, evidence = run_pelican('https://example.test', 'private-key', 'OpenAI Chat Completions', MODEL)
        assert score is None
        assert evidence['success'] and evidence['animationDetected'] and evidence['codePresent']
        assert evidence['requestCount'] == 1 and evidence['elapsedMs'] >= 0
        assert 'private-key' not in json.dumps(evidence)
    assert prompts[0] != prompts[1]
    monkeypatch.setattr(pelican_probe, 'request_probe', lambda *args, **kwargs: {'text': 'No SVG provided'})
    assert run_pelican('', '', '', MODEL)[1]['success'] is False


def test_artwork_is_sanitized_sandboxed_and_never_publishes_private_reports(client):
    identity, slug = fixtures()
    svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script><foreignObject><iframe/></foreignObject><image href="https://evil.test/x"/><use href="https://evil.test/y"/><circle r="4"><animate attributeName="r" values="4;8;4" dur="1s"/></circle><style>@import url(https://evil.test/z);</style><text>CODE</text></svg>'
    with SessionLocal() as db:
        row = db.get(Report, 'history-good')
        row.test_type = '鹈鹕测试';row.evidence = {'svg': svg, 'success': True, 'animationDetected': True, 'codePresent': True}
        db.commit()
    response = client.get(API + '/reports/history-good/artwork/')
    assert response.status_code == 200
    assert 'script-src \'none\'' in response.headers['content-security-policy']
    assert 'sandbox' in response.headers['content-security-policy']
    assert not any(value in response.text for value in ['onload', '<script', 'foreignObject', 'evil.test'])
    assert '<animate' in response.text
    still = client.get(API + '/reports/history-good/artwork/?animated=false')
    assert '<animate' not in still.text and 'animation:none!important' in still.text
    assert 'svg' not in client.get(API + '/reports/history-good/').json()['evidence']
    history = client.get(f'{API}/stations/{slug}/model-tests/?kind=pelican').json()
    assert history['items'][0]['animationDetected'] is True
    assert history['items'][0]['codePresent'] is True
    with SessionLocal() as db:
        db.get(Report, 'history-good').visibility = '内部可见';db.commit()
    assert client.get(API + '/reports/history-good/artwork/').status_code == 404
    login(client)
    assert client.get(API + '/reports/history-good/artwork/').status_code == 200
    with SessionLocal() as db:
        station = db.get(Record, identity);station.status = '已下架';db.commit()
    assert client.get(f'{API}/stations/{slug}/model-tests/').status_code == 404


def test_svg_entities_remote_styles_and_excessive_input_are_rejected():
    import pytest
    for source in ['<!DOCTYPE svg [<!ENTITY x "hello">]><svg>&x;</svg>', '<svg><g></svg>', 'x' * 120001]:
        with pytest.raises(ValueError): sanitize_svg(source)


def test_pelican_is_selectable_for_plans_and_public_execution_without_making_calls(client, monkeypatch):
    from app.catalog import module
    from app.testing import perform_test
    from app import pelican_probe
    login(client)
    fields = module('plans')['fields']
    assert '鹈鹕测试' in next(field['options'] for field in fields if field['key'] == 'items')
    monkeypatch.setattr('app.testing.validate_target', lambda _: None)
    response = client.post('/api/v1/tests/executions/', json={
        'baseUrl': 'https://relay.example.test', 'secret': 'fixture-not-a-real-key',
        'model': MODEL, 'protocol': 'OpenAI Chat Completions', 'type': '鹈鹕测试'})
    assert response.status_code == 202
    with SessionLocal() as db:
        job = db.get(Execution, response.json()['id'])
        assert job.settings['timeout'] == 3600 and job.targets[0]['items'] == ['鹈鹕测试']
    monkeypatch.setattr(pelican_probe, 'run_pelican', lambda *args, **kwargs: (None, {'testType': '鹈鹕测试', 'success': False}))
    assert perform_test('', '', '', MODEL, '鹈鹕测试')[1]['testType'] == '鹈鹕测试'


def test_failed_request_is_red_even_if_an_old_candidate_was_saved(client):
    _, slug = fixtures()
    with SessionLocal() as db:
        row = db.get(Report, 'history-good')
        row.evidence = {**row.evidence, 'success': False}
        db.commit()
    history = client.get(f'{API}/stations/{slug}/model-tests/', params={'model': MODEL, 'group': 'standard'}).json()
    assert history['items'][0]['state'] == 'failed'
