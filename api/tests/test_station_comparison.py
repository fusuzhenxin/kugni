from datetime import timedelta
import json

from sqlalchemy import select

from app.db import SessionLocal
from app.models import Execution, Record, Report, now
from app.station_comparison import station_for_endpoint
from .conftest import login

API = '/api/v1'
MODEL = 'gpt-comparison-fixture'


def prepare():
    with SessionLocal() as db:
        stations = list(db.scalars(select(Record).where(Record.module == 'stations').limit(2)))
        for i, station in enumerate(stations):
            source = db.scalar(select(Record).where(Record.module == 'source-pricing', Record.slug == station.slug))
            if not source:
                source = Record(module='source-pricing', slug=station.slug, name=station.name)
                db.add(source)
            source.status = '已发布'
            source.data = {'collectedAt': now().isoformat(), 'rows': [
                {'cells': [MODEL, 'standard', '0.5x', '来源原文', '—'], 'pricing': {
                    'currency': 'CNY' if i == 0 else '未确认', 'unit': '百万 Token',
                    'input': 0 if i == 0 else None, 'output': 5 if i == 0 else None,
                    'unitVerified': i == 0}},
                {'cells': [MODEL + '-thinking', 'other', '1x', '—', '—']}]}
        db.commit()
        return [s.id for s in stations]


def fetch(client, ids, model=MODEL):
    response = client.get(API + '/public/station-comparison/', params={'stations': ','.join(ids), 'model': model})
    assert response.status_code == 200, response.text
    return response.json()


def test_same_model_quotes_unknown_prices_and_missing_tests(client):
    ids = prepare()
    result = fetch(client, ids)
    assert [item['id'] for item in result['items']] == ids
    assert len(result['items'][0]['quotes']) == 1
    assert result['items'][0]['quotes'][0]['pricing']['input'] == 0
    assert result['items'][1]['quotes'][0]['pricing']['input'] is None
    assert result['items'][1]['quotes'][0]['pricing']['unitVerified'] is False
    assert all(not item['reports'] for item in result['items'])
    assert next(m for m in result['models'] if m['id'] == MODEL)['providers'] == 2
    missing = fetch(client, ids, 'unlisted-model')
    assert all(not item['quotes'] and not item['reports'] and not item['modelListed'] for item in missing['items'])
    assert client.get(API + '/public/station-comparison/', params={'stations': ','.join(ids * 3 + ['a','b','c'])}).status_code == 422
    assert client.get(API + '/public/station-comparison/', params={'stations': 'nonexistent'}).status_code == 404


def test_only_latest_approved_public_report_for_exact_model_and_station(client):
    ids = prepare()
    with SessionLocal() as db:
        job = Execution(name='comparison fixture', settings={}, targets=[], total=1)
        db.add(job); db.flush()
        def report(id, **values):
            args = dict(id=id, execution_id=job.id, station_id=ids[0], model=MODEL,
                test_type='中转站检测', score=80, status='已通过', visibility='公开可见',
                created_at=now() - timedelta(hours=1), evidence={})
            args.update(values)
            db.add(Report(**args))
        report('public-old', score=10)
        report('public-latest', created_at=now(), score=92, share_token='never-expose', evidence={
            'complete': True, 'version': 'relay-v1', 'protocol': 'OpenAI Responses', 'ttftMs': 0,
            'tokensPerSecond': 31, 'checks': [{'id':'stream','label':'流式响应','status':'pass','raw':'hidden'}],
            'samples': [{'raw':'PRIVATE_RESPONSE'}], 'secret':'PRIVATE_SECRET'})
        report('private-result', created_at=now(), score=99, visibility='内部可见')
        report('unreviewed-result', created_at=now(), score=99, status='待审核')
        report('other-model', created_at=now(), model=MODEL + '-thinking')
        report('other-station', station_id=ids[1], created_at=now(), score=70)
        report('candy-latest', test_type='糖果测试', score=0, evidence={'correct':0,'total':20,'version':'candy-v1'})
        db.commit()
    result = fetch(client, ids)
    first = result['items'][0]['reports']
    assert first['中转站检测']['id'] == 'public-latest'
    assert first['中转站检测']['metrics']['ttftMs'] == 0
    assert first['中转站检测']['checks'] == [{'id':'stream','label':'流式响应','status':'pass'}]
    assert first['糖果测试']['metrics']['correct'] == 0
    assert result['items'][1]['reports']['中转站检测']['id'] == 'other-station'
    encoded = json.dumps(result)
    assert all(secret not in encoded for secret in ['PRIVATE_RESPONSE','PRIVATE_SECRET','never-expose','private-result','unreviewed-result'])


def test_channel_mapping_is_exact_and_expired_status_not_healthy(client):
    ids = prepare()
    with SessionLocal() as db:
        station = db.get(Record, ids[0])
        station.data = {**station.data, '_channelSnapshot': {'sourceType':'fixture',
            'collectedAt': now().isoformat(), 'expiresAt':(now() - timedelta(hours=1)).isoformat(),
            'channels':[{'id':'exact','name':'Exact','modelIds':[MODEL],'status':'正常'},
                        {'id':'thinking','name':'Other','modelIds':[MODEL + '-thinking'],'status':'正常'}]}}
        db.commit()
    item = fetch(client, ids)['items'][0]
    assert item['channelSnapshot']['stale'] is True
    assert len(item['channels']) == 1 and item['channels'][0]['id'] == 'exact'
    assert item['channels'][0]['status'] == '未核验'


def test_future_checks_link_known_endpoint_without_auto_publishing(client, monkeypatch):
    ids = prepare()
    with SessionLocal() as db:
        station = db.get(Record, ids[0])
        station.data = {**station.data, 'domain':'https://comparison.example'}
        db.commit()
        assert station_for_endpoint(db, 'https://comparison.example/v1/') == ids[0]
        assert station_for_endpoint(db, 'https://different.comparison.example/v1') is None
        assert station_for_endpoint(db, 'https://comparison.example/other/v1') is None
    login(client)
    monkeypatch.setattr('app.testing.validate_target', lambda url: None)
    response = client.post(API + '/tests/executions/', json={'baseUrl':'https://comparison.example/v1',
        'secret':'fixture-not-a-real-key','model':MODEL})
    assert response.status_code == 202
    with SessionLocal() as db:
        job = db.get(Execution, response.json()['id'])
        assert job.targets[0]['station'] == ids[0]
        assert job.settings['publishPolicy'] == '仅内部'
    assert not fetch(client, ids)['items'][0]['reports']


def test_curated_price_units_are_normalized_without_currency_conversion(client):
    ids = prepare()
    with SessionLocal() as db:
        db.add(Record(module='pricing', name='Curated CNY', status='启用', data={
            'station':ids[0], 'modelId':MODEL, 'input':.002, 'output':.005,
            'cache':0, 'currency':'CNY', 'unit':'千 Token'}))
        db.add(Record(module='pricing', name='Unknown unit', status='启用', data={
            'station':ids[1], 'modelId':MODEL, 'input':10, 'currency':'USD'}))
        db.commit()
    result = fetch(client, ids)
    first = result['items'][0]['quotes'][-1]['pricing']
    assert first['input'] == 2 and first['output'] == 5 and first['cache'] == 0
    assert first['unit'] == '百万 Token' and first['currency'] == 'CNY' and first['unitVerified']
    assert not result['items'][1]['quotes'][-1]['pricing']['unitVerified']
