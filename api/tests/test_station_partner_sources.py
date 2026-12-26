from copy import deepcopy
from datetime import timedelta, timezone

import pytest

from app.models import now
from app.station_partner_catalog import nftai_catalog, buytoken_catalog, yuan_sub2_catalog
from app.station_partner_status import public_json_channels, buytoken_channels, short_date
from app.station_sources import ADAPTERS, needs_account

CFG = {'sourceBaseUrl': 'https://example.com', 'interval': 30}


def nft_fixture():
    return {'synced_at': now().isoformat() + 'Z', 'markup': 1.3, 'vendors': [{'key': 'claude', 'groups': [
        {'name': 'Public group', 'source_id': 10, 'backend_id': 999, 'rate': 1.1, 'models': [
            {'id': 'exact-id', 'price': {'input': 4.4, 'output': 22, 'cache_read': .22},
             'long': {'label': '>200K', 'price': {'input': 8.8, 'output': 33, 'cache_read': .44}}}]}]}]}


def test_nftai_final_prices_are_cny_and_markup_is_not_applied_twice():
    row = nftai_catalog(nft_fixture(), CFG)['rows'][0]['pricing']
    assert row['currency'] == 'CNY' and row['input'] == 4.4 and row['output'] == 22
    assert row['cache'] == .22 and row['tiers'][1]['minInputTokens'] == 200001
    assert row['tiers'][1]['input'] == 8.8


def test_nftai_time_and_media_are_not_flattened_into_simple_prices():
    data = nft_fixture(); group = data['vendors'][0]['groups'][0]
    group['models'][0]['peak_price'] = {'input': 8.8, 'output': 44}
    group['media'] = [{'id': 'image-exact', 'specs': [{'spec': '1K', 'unit': '张', 'price': .13}]}]
    rows = nftai_catalog(data, CFG)['rows']
    assert not rows[0]['pricing']['unitVerified'] and rows[0]['pricing']['sourcePrices']['peak_price']['input'] == 8.8
    assert rows[1]['pricing']['modelId'] == 'image-exact' and rows[1]['pricing']['input'] is None


def test_yuan_sub2_uses_exact_public_multiplier_context_tiers_and_unpriced_ids():
    raw = {'code': 0, 'data': {'groups': [{'name': 'Exact group', 'rate_multiplier': .5, 'models': [
        {'name': 'exact', 'pricing': {'billing_mode': 'token', 'input_price': .000005,
                                    'output_price': .00003, 'cache_read_price': .0000005}},
        {'name': 'video', 'pricing': None}]}]}}
    original = deepcopy(raw)
    result = yuan_sub2_catalog(raw, CFG)
    assert raw == original and result['modelCount'] == 2
    assert result['rows'][0]['pricing']['currency'] == 'CNY'
    assert result['rows'][0]['pricing']['input'] == 2.5
    assert '¥2.5' in result['rows'][0]['cells'][3]
    assert not result['rows'][1]['pricing']['unitVerified']


def buy_html(detail=''):
    return '''<span>人民币，每百万 tokens</span><section data-market-group="cc"><b class="market-group-tag">Exact group</b>
    <table><tr class="market-model-row" data-multiplier="1.6"><td class="market-model-name"><code>model-exact</code></td>
    <td data-label="输入">¥12.8</td><td data-label="输出">¥64</td><td data-label="缓存读取">¥0.32</td></tr>''' + detail + '</table></section>'


def test_buytoken_source_html_keeps_cny_final_price_and_rejects_changed_units():
    row = buytoken_catalog(buy_html(), CFG)['rows'][0]['pricing']
    assert row['input'] == 12.8 and row['output'] == 64 and row['cache'] == .32
    with pytest.raises(ValueError): buytoken_catalog(buy_html().replace('人民币', '美元'), CFG)
    with pytest.raises(ValueError): buytoken_catalog(buy_html().replace('¥12.8', '待定'), CFG)
    row = buytoken_catalog(buy_html('<tr class="market-detail-row"><td>长上下文价格另计</td></tr>'), CFG)['rows'][0]['pricing']
    assert not row['unitVerified'] and row['sourcePriceNote']
    detail = '<tr class="market-detail-row"><td><table><tr class="market-detail-sec"><td>输入超过 200K 时，整单按下面的价格</td></tr></table></td></tr>'
    assert not buytoken_catalog(buy_html(detail), CFG)['rows'][0]['pricing']['unitVerified']


class Client:
    def __init__(self, routes): self.routes = routes
    def get(self, url): return self.routes[url.removeprefix(CFG['sourceBaseUrl'])]


def test_nftai_status_joins_source_id_not_backend_id_and_keeps_source_timestamps():
    at = (now() - timedelta(minutes=1)).isoformat() + 'Z'
    status = {'updated': at, 'bucket_seconds': 1800, 'groups': {'10': {
        'state': 'warn', 'ttft_ms': 3210, 'uptime24': .9, 'buckets': [{'start': at, 's': 'down', 't': 4000}]}}}
    routes = {'/pricing-data.json': nft_fixture(), '/status-data.json': status}
    cfg = {**CFG, 'statusAdapter': 'NFTAI 公开渠道状态'}
    snapshot = public_json_channels(Client(routes), cfg)
    assert snapshot['heartbeatMaxAgeSeconds'] == 900
    row = snapshot['channels'][0]
    assert row['id'] == 'nftai:10' and row['group'] == 'Public group'
    assert row['status'] == '性能下降' and row['uptime24h'] == 90 and 'successRate' not in row
    assert row['ttftMs'] == 3210 and 'ttftP50Ms' not in row
    assert row['history'][0]['status'] == '异常' and row['history'][0]['latencyMs'] == 4000
    status['updated'] = (now() - timedelta(days=1)).isoformat() + 'Z'
    assert public_json_channels(Client(routes), cfg)['channels'][0]['status'] == '未核验'


def test_codecat_maintenance_unknown_and_missing_samples_are_not_turned_green():
    at = now().isoformat() + 'Z'
    routes = {'/api/v1/status': {'code': 0, 'data': {'groups': [
        {'id': '1', 'name': 'Maint', 'state': 'maintenance', 'observed_at': at,
         'buckets': [{'start_at': at, 'state': 'maintenance'}]},
        {'id': '2', 'name': 'No samples', 'state': 'healthy', 'buckets': []}]}}}
    rows = public_json_channels(Client(routes), {**CFG, 'statusAdapter': 'Codecat 公开渠道状态'})['channels']
    assert rows[0]['status'] == rows[0]['history'][0]['status'] == '维护中'
    assert rows[1]['status'] == '未核验' and rows[1]['history'] == []
    assert 'successRate' not in rows[1]


def test_buytoken_real_history_does_not_fabricate_full_heartbeat_date():
    at = (now().replace(tzinfo=timezone.utc) - timedelta(minutes=30)).astimezone(timezone(timedelta(hours=8)))
    label = at.strftime('%m/%d %H:%M')
    html = f'''<div class="gs-fine"><div class="gs-f"><span class="gs-gname">Exact group</span>
    <div class="gs-strip"><span class="gs-sq gs-ok"><b class="gs-tt">{label} – 00:00</b></span></div></div></div>'''
    row = buytoken_channels(html, {**CFG, 'statusAdapter': 'BuyToken 公开渠道状态'})['channels'][0]
    assert row['status'] == '未核验' and row['heartbeatAt'] == ''
    assert len(row['history']) == 1 and row['reportedStatus'] == '正常'
    with pytest.raises(ValueError): short_date('not-a-date')


def test_public_adapters_available_without_credentials():
    for name in ['NFTAI 公开渠道状态', 'BuyToken 公开渠道状态', '真API 公开渠道状态', 'Codecat 公开渠道状态']:
        assert name in ADAPTERS
        assert not needs_account({'datasets': ['渠道状态'], 'statusAdapter': name})
