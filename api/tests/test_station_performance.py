from copy import deepcopy
from datetime import timedelta, timezone
from urllib.parse import parse_qs, urlparse

import pytest
from app.models import now
from app.station_performance_adapter import performance_channels, ADAPTER


def fixture():
    end = now().replace(tzinfo=timezone.utc)
    bucket = (end - timedelta(minutes=10)).timestamp()
    window = dict(window_start=(end-timedelta(hours=24)).timestamp(), window_end=end.timestamp())
    values = dict(success_rate=93.5, avg_latency_ms=12000, avg_ttft_ms=2400, avg_tps=36.2)
    summary = {**window, 'summary': values, 'models': [{'model_name': 'gpt-exact', **values,
        'recent_success_series': [{'ts': bucket, 'success_rate': 93.5}]}]}
    detail = {**window, 'model_name': 'gpt-exact', 'groups': [
        {'group': 'real-group', **values, 'success_rate': 50,
         'series': [{'ts': bucket, **values, 'success_rate': 50},
                    {'ts': (end+timedelta(hours=1)).timestamp(), **values}]}]}
    class Client:
        def get(self, url):
            parsed = urlparse(url)
            if parsed.path.endswith('/summary'):
                assert parse_qs(parsed.query) == {'hours': ['24']}
                return {'success': True, 'data': summary}
            assert parse_qs(parsed.query) == {'model': ['gpt-exact'], 'hours': ['24']}
            return {'success': True, 'data': detail}
    return Client(), summary, detail


CFG = {'statusAdapter': ADAPTER, 'sourceBaseUrl': 'https://example.com', '_monitorModelIds': ['gpt-exact'], 'schedule': '每日定时', 'dailyTime': '04:25', 'interval': 30}


def test_exact_model_group_and_summary_never_share_metrics():
    client, _, _ = fixture()
    result = performance_channels(client, CFG)
    summary, group = result['modelChannels']
    assert summary['scope'] == 'model-summary' and summary['successRate'] == 93.5
    assert group['scope'] == 'model-group' and group['successRate'] == 50
    assert group['modelIds'] == ['gpt-exact'] and group['group'] == 'real-group'
    assert group['avgLatencyMs'] == 12000 and group['avgTtftMs'] == 2400 and group['avgTps'] == 36.2
    history = group['windows']['24h']['history']
    assert len(history) == 1 and 0 < history[0]['seconds'] < 700
    assert history[0]['latencyMs'] == 12000 and history[0]['ttftMs'] == 2400
    aggregate = result['channels'][0]
    assert 'successRate' not in aggregate and 'avgLatencyMs' not in aggregate
    assert 'successRate' not in aggregate['windows']['24h']
    assert 'successRate' not in aggregate['windows']['24h']['history'][0]
    assert result['supportedRanges'] == ['24h']


def test_detail_identity_mismatch_keeps_only_model_summary():
    client, _, detail = fixture()
    detail['model_name'] = 'different-model'
    result = performance_channels(client, CFG)
    assert len(result['modelChannels']) == 1 and result['channels'] == []
    assert result['historyWarnings']


def test_no_metrics_for_unknown_model_or_empty_source_preserves_existing_snapshot():
    client, summary, _ = fixture()
    with pytest.raises(ValueError, match='保留上次记录'):
        performance_channels(client, {**CFG, '_monitorModelIds': ['other']})
    summary['models'] = []
    with pytest.raises(ValueError, match='保留上次记录'):
        performance_channels(client, CFG)


def test_missing_hours_zero_speed_and_unavailable_rates_are_not_fabricated():
    client, summary, detail = fixture()
    model = summary['models'][0]
    model['recent_success_series'] = []
    detail['groups'][0].update(avg_tps=0, avg_latency_ms=0, success_rate=None,
        series=[{'ts': detail['window_end']-600, 'success_rate': None},
                {'ts': detail['window_start']-3600, 'success_rate': 100}])
    result = performance_channels(client, CFG)
    row = result['modelChannels'][1]
    assert row['status'] == '未知' and row['avgTps'] is None and row['avgLatencyMs'] is None
    assert len(row['windows']['24h']['history']) == 1
    assert row['windows']['24h']['history'][0]['status'] == '未知'
    assert result['modelChannels'][0]['windows']['24h']['history'] == []


def test_invalid_period_and_duplicate_model_rejected():
    client, summary, _ = fixture()
    summary['models'].append(deepcopy(summary['models'][0]))
    with pytest.raises(ValueError, match='重复'):
        performance_channels(client, CFG)
    summary['window_start'] = summary['window_end']-172800
    with pytest.raises(ValueError, match='周期无效'):
        performance_channels(client, CFG)


def test_authenticated_performance_uses_bound_session_without_public_fallback():
    from app.station_performance_adapter import AUTH_ADAPTER
    client, _, detail = fixture()
    detail['groups'] = []
    class Remote:
        def get(self, path, *, envelope=False):
            assert path.startswith('/api/perf-metrics') and envelope is True
            return client.get('https://example.com' + path)
    class Public:
        def get(self, url):
            pytest.fail('Authenticated model performance must use the bound session')
    result = performance_channels(Public(), {**CFG, 'statusAdapter': AUTH_ADAPTER}, Remote())
    assert result['channels'] == [] and len(result['modelChannels']) == 1
    assert result['modelChannels'][0]['windows']['24h']['successRate'] == 93.5
    with pytest.raises(ValueError, match='采集账号'):
        performance_channels(Public(), {**CFG, 'statusAdapter': AUTH_ADAPTER})


def test_status_only_worker_authenticates_and_uses_exact_catalog(monkeypatch):
    from sqlalchemy import select
    from app.db import SessionLocal
    from app.models import Record
    from app import station_sources as sources
    from app.station_performance_adapter import AUTH_ADAPTER
    from .test_station_sources import task, run
    client, _, _ = fixture()
    tid, station_id, slug = task(['渠道状态'], statusAdapter=AUTH_ADAPTER)
    class Remote:
        def get(self, path, *, envelope=False):
            assert envelope
            return client.get('https://example.com' + path)
    with SessionLocal() as db:
        t = db.get(Record, tid)
        account = Record(module='station-source-accounts', name='Test account', status='启用', owner_id='admin-root', data={
            'station':station_id, 'baseUrl':'https://example.com', 'adapter':'New API'})
        db.add(account);db.flush()
        t.data = {**t.data,'sourceAccount':account.id}
        db.add(Record(module='source-pricing',slug=slug,name='Exact catalog',status='启用',data={'rows':[{'cells':['gpt-exact']}]}))
        db.commit()
        cfg = {**t.data}
        assert sources.needs_account(cfg)
        sources.account_binding(db,cfg)
        account.data = {**account.data,'adapter':'Yomi API'}
        sources.account_binding(db,cfg)
        sources.account_binding(db,{**cfg, 'datasets':['模型与报价'], 'pricingAdapter':'New API 登录报价'})
        account.data = {**account.data,'adapter':'Sub2API'}
        from fastapi import HTTPException
        with pytest.raises(HTTPException) as exc:
            sources.account_binding(db,cfg)
        assert exc.value.status_code == 422
        db.rollback()
    monkeypatch.setattr('app.station_source_auth.account_client', lambda aid: Remote())
    result = run(tid, client)
    assert result.status == '已完成' and not result.data['errors']
    with SessionLocal() as db:
        snapshot = db.get(Record,station_id).data['_channelSnapshot']
        assert snapshot['sourceType'] == AUTH_ADAPTER
        assert len(snapshot['modelChannels']) == 2
        assert snapshot['modelChannels'][0]['modelIds'] == ['gpt-exact']


def test_legacy_summary_without_timestamps_never_turns_recent_rates_into_hours():
    from app.station_performance_adapter import LEGACY_ADAPTER
    client, summary, detail = fixture()
    for source in [summary, detail]:
        source.pop('window_start');source.pop('window_end')
    summary['models'][0].pop('recent_success_series')
    summary['models'][0]['recent_success_rates'] = [10, 90, 100]
    result = performance_channels(client, {**CFG,'statusAdapter':LEGACY_ADAPTER})
    assert result['modelChannels'][0]['windows']['24h']['history'] == []
    assert len(result['modelChannels'][1]['windows']['24h']['history']) == 1
    assert result['windowBasis'] == 'requested-24h'
    assert 'sourceWindowStart' not in result and 'sourceWindowEnd' not in result
    with pytest.raises(ValueError, match='周期无效'):
        performance_channels(client, CFG)


def test_worker_fetches_new_catalog_before_selecting_performance_models(monkeypatch):
    from .test_station_sources import task,run
    from app.station_catalog_adapters import Catalog
    from app import station_sources as sources
    tid, station, slug = task(['渠道状态','模型与报价'],statusAdapter=ADAPTER,pricingAdapter='New API 公开报价')
    def fetch(client,cfg,remote):
        out = Catalog(cfg,'/api/pricing','/pricing')
        out.add('newly-added-exact-model','Group',currency='USD',input=1,output=2,mode='standard')
        return out.finish()
    def status(client,cfg,remote=None):
        assert cfg['_monitorModelIds'] == ['newly-added-exact-model']
        return {'sourceType':ADAPTER,'sourceUrl':'https://example.com/pricing','channels':[], 'modelChannels':[],
                'collectedAt':now().isoformat(),'expiresAt':(now()+timedelta(days=1)).isoformat()}
    monkeypatch.setattr('app.station_pricing.fetch_pricing',fetch)
    monkeypatch.setattr(sources,'performance_channels',status)
    job=run(tid,object())
    assert job.status == '已完成' and not job.data['errors']
