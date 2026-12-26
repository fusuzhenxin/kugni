import copy

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Record
from app.station_pricing import parse_pricing, fetch_pricing, public_price_basis, context_price_tiers
from .test_station_sources import task, run


RAW = {'success': True, 'group_ratio': {'Pro': .2, 'Max': .5}, 'data': [
    {'model_name': 'gpt-a', 'enable_groups': ['Pro', 'Max'], 'quota_type': 0, 'model_ratio': 4, 'completion_ratio': 3, 'cache_ratio': .1},
    {'model_name': 'gpt-image', 'enable_groups': ['Pro'], 'quota_type': 1, 'model_price': .25},
]}
CFG = {'sourceBaseUrl': 'https://example.com'}


def test_context_tiers_are_parsed_as_data_with_exact_boundaries_and_no_expression_execution():
    basis = {'currency': 'CNY', 'displayExchangeRate': 1}
    expression = 'len <= 272000 ? tier("标准", p * 10 + c * 50 + cr * 1 + cc * 12.5) : tier("长", p * 20 + c * 75 + cr * 2 + 25 * cc12h)'
    tiers = context_price_tiers(expression, .2, basis)
    assert tiers == [
        {'minInputTokens': 0, 'maxInputTokens': 272000, 'input': 2, 'output': 10, 'cache': .2},
        {'minInputTokens': 272001, 'maxInputTokens': None, 'input': 4, 'output': 15, 'cache': .4},
    ]
    assert context_price_tiers(expression.replace('<=', '<'), .2, basis)[0]['maxInputTokens'] == 271999
    for unsafe in [expression + ' * param("service_tier")', expression.replace('p * 10', 'p * __import__("os")'),
                   expression.replace('p * 10', 'p * 10 - 1'), expression.replace('cr * 1', 'unknown * 1'),
                   expression.replace('p * 10', 'p * 10 + p * 20')]:
        assert context_price_tiers(unsafe, .2, basis) == []
    assert context_price_tiers(expression, .2, None) == []


def test_automatic_currency_config_supports_context_prices_and_does_not_guess_cache_rates():
    raw = copy.deepcopy(RAW)
    raw['data'][0].update(quota_type=1, model_ratio=0, model_price=0, billing_mode='tiered_expr',
        billing_expr='len < 200001 ? tier("short", p * 10 + c * 50) : tier("long", p * 20 + c * 75)')
    class Client:
        def get(self, url):
            return {'success': True, 'data': {'quota_display_type': 'USD', 'quota_per_unit': 500000}} if url.endswith('/api/status') else raw
    source = fetch_pricing(Client(), CFG)
    price = source['rows'][0]['pricing']
    assert price['unitVerified'] and price['unit'] == '百万 Token'
    assert price['input'] == 2 and price['output'] == 10 and price['cache'] is None
    assert price['tiers'][0]['maxInputTokens'] == 200000
    assert '单次输入≤200000' in source['rows'][0]['cells'][3]


def test_public_quota_currency_settings_enable_automatic_units_without_assumed_fx():
    def status(kind, **extra):
        return {'success': True, 'data': {'quota_display_type': kind, 'quota_per_unit': 500000, **extra}}
    assert public_price_basis(status('USD', usd_exchange_rate=7.3), CFG['sourceBaseUrl'])['tokenPriceBase'] == 2
    cny = public_price_basis(status('CNY', usd_exchange_rate=7), CFG['sourceBaseUrl'])
    assert cny['currency'] == 'CNY' and cny['tokenPriceBase'] == 14
    custom = public_price_basis(status('CUSTOM', custom_currency_symbol='CNY', custom_currency_exchange_rate=.7), CFG['sourceBaseUrl'])
    assert custom['currency'] == 'CNY' and custom['tokenPriceBase'] == 1.4
    for invalid in [status('TOKENS'), status('CNY'), status('CNY', usd_exchange_rate=0),
                    status('CUSTOM', custom_currency_symbol='$', custom_currency_exchange_rate=1),
                    {'success': True, 'data': {'quota_display_type': 'USD', 'quota_per_unit': 100}}]:
        assert public_price_basis(invalid, CFG['sourceBaseUrl']) is None

    class Client:
        def get(self, url):
            return status('USD') if url.endswith('/api/status') else copy.deepcopy(RAW)
    result = fetch_pricing(Client(), CFG)
    assert result['rows'][0]['pricing']['input'] == pytest.approx(1.6)
    assert result['priceBasis']['sourceUrl'] == CFG['sourceBaseUrl'] + '/api/status'
    assert result['priceBasis']['currency'] == 'USD'
    # A configured currency must not silently be replaced by a different one.
    result = fetch_pricing(Client(), {**CFG, 'priceCurrency': 'CNY'})
    assert result['rows'][0]['pricing']['input'] is None and 'priceBasis' not in result


def test_unconfigured_zero_is_not_an_advertised_free_model_but_explicit_free_groups_are_valid():
    raw = copy.deepcopy(RAW)
    raw['data'][0]['model_ratio'] = 0
    result = parse_pricing(raw, {**CFG, 'priceCurrency': 'USD', 'tokenPriceBase': 2})
    assert not result['rows'][0]['pricing']['unitVerified']
    assert result['rows'][0]['cells'][3] == '未配置报价'
    raw['data'][0]['price_configured'] = True
    result = parse_pricing(raw, {**CFG, 'priceCurrency': 'USD', 'tokenPriceBase': 2})
    assert result['rows'][0]['pricing']['input'] == 0 and result['rows'][0]['pricing']['unitVerified']
    raw = copy.deepcopy(RAW)
    raw['group_ratio']['Pro'] = 0
    result = parse_pricing(raw, {**CFG, 'priceCurrency': 'USD', 'tokenPriceBase': 2})
    assert result['rows'][0]['pricing']['input'] == 0 and result['rows'][0]['pricing']['unitVerified']


def test_public_ratios_have_exact_groups_zero_values_and_no_inferred_currency():
    raw = copy.deepcopy(RAW)
    raw['group_ratio']['Pro'] = 0
    result = parse_pricing(raw, CFG)
    a, b, image = result['rows']
    assert a['cells'][:3] == ['gpt-a', 'Pro', '0x']
    assert a['pricing']['input'] is None and not a['pricing']['unitVerified']
    assert a['pricing']['cacheRatio'] == .1
    assert b['pricing']['groupRatio'] == .5
    assert '来源单位' in image['cells'][3]
    assert result['modelIds'] == ['gpt-a', 'gpt-image'] and result['groupCount'] == 2


def test_confirmed_units_compute_prices_but_never_evaluate_tier_expressions():
    cfg = {**CFG, 'priceCurrency': 'USD', 'tokenPriceBase': 2}
    result = parse_pricing(RAW, cfg)
    assert result['rows'][0]['pricing']['input'] == pytest.approx(1.6)
    assert result['rows'][0]['pricing']['output'] == pytest.approx(4.8)
    assert result['rows'][0]['pricing']['cache'] == pytest.approx(.16)
    assert result['rows'][2]['pricing']['pricePerCall'] == pytest.approx(.05)
    raw = copy.deepcopy(RAW)
    raw['data'][0].update(billing_mode='tiered_expr', billing_expr='tier("standard", p * 8 + c * 24)')
    result = parse_pricing(raw, cfg)
    assert result['rows'][0]['pricing']['input'] is None
    assert result['rows'][0]['cells'][3] == '阶梯/动态计费'
    assert result['rows'][0]['pricing']['billingExpression'].startswith('tier(')


def test_empty_duplicate_or_broken_catalog_is_not_a_successful_replacement():
    for raw in [{'success': True, 'data': []}, {'success': False, 'data': RAW['data']},
                {**RAW, 'data': [RAW['data'][0], RAW['data'][0]]},
                {**RAW, 'data': [{**RAW['data'][0], 'enable_groups': ['Pro', 'Pro']}]}]:
        with pytest.raises(ValueError): parse_pricing(raw, CFG)


def test_real_worker_path_replaces_old_source_quotes_and_failure_keeps_them(client):
    class PublicPricing:
        data = RAW
        def get(self, url):
            if url.endswith('/api/status'): return {'success': True, 'data': {}}
            assert url.endswith('/api/pricing')
            return self.data
    tid, sid, slug = task(['模型与报价'])
    with SessionLocal() as db:
        station = db.get(Record, sid)
        curated = station.data['models']
    source = PublicPricing()
    result = run(tid, source)
    assert result.status == '部分成功' and result.data['modelCount'] == 2 and result.data['quoteCount'] == 3
    response = client.get('/api/v1/public/stations/' + slug + '/').json()
    assert response['models'] == curated and response['modelCount'] == 2
    assert response['sourcePricing']['modelIds'] == ['gpt-a', 'gpt-image']
    assert len(response['sourcePricing']['rows']) == 3
    source.data = {'success': True, 'data': []}
    assert run(tid, source).status == '失败'
    unchanged = client.get('/api/v1/public/stations/' + slug + '/').json()['sourcePricing']
    assert unchanged == response['sourcePricing']
