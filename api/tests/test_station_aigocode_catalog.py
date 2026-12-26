from copy import deepcopy

import pytest

from app.station_aigocode_catalog import ADAPTER, STATUS_ADAPTER, parse_catalog, catalog_status
from app.station_pricing import fetch_pricing

CFG = {'sourceBaseUrl': 'https://provider.example', 'pricingAdapter': ADAPTER, 'statusAdapter': STATUS_ADAPTER}
HTML = '<main>充值 ¥1 = 1 额度，分组价格以人民币展示</main>'


def model(**extra):
    return {'modelId': 'exact-api-id', 'category': 'text', 'code': 'PLATFORM_CREDITS_PER_MILLION',
            'displayKind': 'platform_credits', 'inputQuotaPer1M': 17.6, 'outputQuotaPer1M': 88,
            'cacheReadQuotaPer1M': .44, 'cacheWriteQuotaPer1M': 22, 'cacheWrite1hQuotaPer1M': 35.2,
            'rateMultiplier': 2.2, 'officialInputPricePer1M': 8, **extra}


def data(item=None):
    return {'groups': [{'id': '174', 'name': 'Real group', 'description': '{"available":true,"currency":"USD"}',
                        'rateMultiplier': 2.2, 'models': [item or model()]}]}


def test_final_cny_amounts_do_not_repeat_multiplier_or_official_exchange_rate():
    result = parse_catalog(data(), HTML, CFG)
    row = result['rows'][0]
    assert result['modelIds'] == ['exact-api-id'] and result['modelCount'] == 1
    assert row['pricing']['input'] == 17.6 and row['pricing']['output'] == 88
    assert row['pricing']['currency'] == 'CNY' and row['pricing']['unitVerified']
    assert row['pricing']['cacheWrite'] == 22 and row['pricing']['cacheWrite1h'] == 35.2
    assert row['pricing']['cache'] == .44
    assert row['cells'][2] == '¥2.2 / $1'
    with pytest.raises(ValueError, match='换算未核实'):
        parse_catalog(data(), HTML.replace('1 额度', '10 额度'), CFG)


@pytest.mark.parametrize('labels,maximum', [(['≤ 272K tokens', '> 272K tokens'], 272000),
                                         (['< 200K tokens', '≥ 200K tokens'], 199999)])
def test_context_boundaries_preserve_inclusive_and_exclusive_pricing(labels, maximum):
    low, high = model(label=labels[0]), model(label=labels[1], inputQuotaPer1M=35.2)
    result = parse_catalog(data(model(contextTiers=[low, high])), HTML, CFG)
    p = result['rows'][0]['pricing']
    assert p['billingMode'] == 'tiered_expr'
    assert p['tiers'][0]['maxInputTokens'] == maximum and p['tiers'][1]['minInputTokens'] == maximum + 1
    assert p['tiers'][1]['input'] == 35.2 and p['tiers'][1]['cacheWrite1h'] == 35.2


def test_time_prices_keep_real_schedule_without_a_fixed_comparable_rate():
    peak = model(id='peak', schedule={'timezone': 'Asia/Shanghai', 'daysOfWeek': [1, 2, 3, 4, 5],
                                     'windows': [{'start': '09:00', 'end': '12:00'}]})
    off = model(id='off_peak', schedule={'timezone': 'Asia/Shanghai'}, inputQuotaPer1M=8.8)
    result = parse_catalog(data(model(timeTiers=[peak, off])), HTML, CFG)
    p = result['rows'][0]['pricing']
    assert p['billingMode'] == 'source-time-tiers' and p['dynamic']
    assert p['timeTiers'][1]['input'] == 8.8
    assert p['timeTiers'][0]['schedule']['windows'][0]['start'] == '09:00'
    assert '分时计费' in result['rows'][0]['cells'][3]


def test_image_specifications_never_become_a_single_flat_call_price():
    image = {'modelId': 'image-model', 'category': 'image', 'billingMode': 'fixed', 'priceUnit': 'request',
             'priceTiers': [{'label': '1K', 'quota': .2}, {'label': '4K', 'quota': .3}]}
    row = parse_catalog(data(image), HTML, CFG)['rows'][0]
    assert row['pricing']['pricePerCall'] is None and not row['pricing']['unitVerified']
    assert row['pricing']['imagePriceTiers'][1] == {'label': '4K', 'pricePerCall': .3}
    assert '1K ¥0.2/次' in row['cells'][3] and '4K ¥0.3/次' in row['cells'][3]


def test_maintenance_groups_excluded_from_prices_but_retained_as_configuration_not_monitoring():
    raw = data()
    maintenance = deepcopy(raw['groups'][0])
    maintenance.update(id='175', name='Maintenance', description='{"available":false}')
    raw['groups'].append(maintenance)
    result = parse_catalog(raw, HTML, CFG)
    assert result['groupCount'] == 1 and result['sourceGroupCount'] == 2
    assert len(result['unavailableGroups']) == 1
    class Client:
        def get(self, url):
            assert url.endswith('/api/public/groups')
            return raw
    snapshot = catalog_status(Client(), CFG)
    assert snapshot['historyKind'] == 'configuration' and snapshot['supportedRanges'] == []
    assert len(snapshot['channels']) == 2
    assert [r['reportedStatus'] for r in snapshot['channels']] == ['已开放', '维护中']
    assert all(r['status'] == '未知' and r['history'] == [] and not r['heartbeatAt'] for r in snapshot['channels'])
    assert all('successRate' not in r and 'avgLatencyMs' not in r for r in snapshot['channels'])


def test_duplicate_ids_or_unknown_units_cannot_replace_previous_catalog():
    raw = data()
    raw['groups'][0]['models'].append(model())
    with pytest.raises(ValueError, match='重复'):
        parse_catalog(raw, HTML, CFG)
    with pytest.raises(ValueError, match='计费单位变化'):
        parse_catalog(data(model(code='UNKNOWN')), HTML, CFG)
    with pytest.raises(ValueError, match='为空'):
        parse_catalog({'groups': []}, HTML, CFG)


def test_public_fetcher_reads_all_groups_and_normalizes_only_published_fields():
    class Client:
        def get(self, url):
            assert url == CFG['sourceBaseUrl'] + '/api/public/groups'
            raw = data()
            raw['groups'][0]['password'] = 'not-published'
            return raw
        def text(self, url):
            assert url == CFG['sourceBaseUrl'] + '/models'
            return HTML
    result = fetch_pricing(Client(), CFG)
    assert result['modelCount'] == 1 and result['sourceUrl'].endswith('/models')
    assert 'not-published' not in str(result)
