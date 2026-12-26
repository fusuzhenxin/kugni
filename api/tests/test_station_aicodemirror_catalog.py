import copy

import pytest

from app.station_aicodemirror_catalog import parse_catalog
from app.station_pricing import fetch_pricing

CFG = {'sourceBaseUrl': 'https://www.aicodemirror.ai', 'pricingAdapter': 'AICodeMirror 公开模型目录'}
PRODUCTS = {'data': [{'code': 'CODEX', 'displayName': 'Codex'}, {'code': 'CLAUDECODE', 'displayName': 'ClaudeCode'}]}
MODELS = {'success': True, 'data': [
    {'product': 'CODEX', 'modelName': 'gpt-6.2-sol', 'isActive': True, 'inputPrice': '2', 'outputPrice': '10', 'cacheReadPrice': '.1'},
    {'product': 'CODEX', 'modelName': '_', 'isActive': True, 'inputPrice': '4', 'outputPrice': '15',
     'description': 'gpt-6.2-sol billing mode for requests with context > 272K (long_context)'},
    {'product': 'CLAUDECODE', 'modelName': 'claude-fable-5-2', 'isActive': True, 'inputPrice': '8', 'outputPrice': '40', 'cacheCreationPrice': '10'},
    {'product': 'CODEX', 'modelName': 'inactive', 'isActive': False},
]}


def test_continuation_rows_are_reference_bands_not_models_and_prices_are_not_used_as_relay_quotes():
    result = parse_catalog(PRODUCTS, MODELS, CFG)
    assert result['modelCount'] == 2 and result['modelIds'] == ['gpt-6.2-sol', 'claude-fable-5-2']
    assert result['sourceRowCount'] == 4 and result['continuationRowCount'] == 1
    first = result['rows'][0]
    assert '官方参考' in first['cells'][3] and '含上下文分段' in first['cells'][3]
    assert first['pricing']['input'] is None and first['pricing']['unitVerified'] is False
    reference = first['pricing']['referencePrices']
    assert reference['input'] == 2 and reference['cache'] == .1
    assert reference['additionalBands'][0]['input'] == 4
    assert result['sourceUrl'].endswith('/dashboard/pricing')


@pytest.mark.parametrize('change', ['unknown_product', 'duplicate', 'unmapped_band', 'invalid_price', 'empty'])
def test_incomplete_or_changed_catalog_raises_to_preserve_last_snapshot(change):
    raw = copy.deepcopy(MODELS)
    if change == 'unknown_product':raw['data'][0]['product'] = 'unknown'
    elif change == 'duplicate':raw['data'].append(copy.deepcopy(raw['data'][0]))
    elif change == 'unmapped_band':raw['data'][1]['description'] = 'another-model billing mode'
    elif change == 'invalid_price':raw['data'][0]['inputPrice'] = 'NaN'
    else:raw['data'] = []
    with pytest.raises(ValueError):parse_catalog(PRODUCTS, raw, CFG)


def test_adapter_reads_the_real_public_endpoints_without_using_login_or_subscription_pricing():
    class Client:
        def __init__(self):self.paths = []
        def get(self, url):
            self.paths.append(url)
            if url.endswith('/api/products'):return PRODUCTS
            assert url.endswith('/api/model-pricing')
            return MODELS
    client = Client()
    assert fetch_pricing(client, CFG)['modelCount'] == 2
    assert client.paths == ['https://www.aicodemirror.ai/api/products', 'https://www.aicodemirror.ai/api/model-pricing']
