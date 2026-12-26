import copy

import pytest

from app.station_catalog_adapters import sub2_catalog, sidrune_catalog, rightcode_catalog, auralink_catalog, openox_catalog, chatanywhere_catalog, aihubmix_catalog
from app.station_pricing import fetch_pricing
from app.station_sources import needs_account, account_binding
from app.models import Record
from app.db import SessionLocal
from fastapi import HTTPException

CFG = {'sourceBaseUrl': 'https://provider.example'}


def test_sub2_applies_group_rate_once_and_converts_per_token_tiers_without_leaking_source_fields():
    raw = {'code': 0, 'data': {'groups': [{'name': 'Pro', 'rate_multiplier': .14, 'account_secret': 'private',
        'models': [{'name': 'exact-model', 'pricing': {'billing_mode': 'token', 'input_price': .000005,
        'output_price': .00003, 'cache_read_price': .0000005, 'intervals': [
            {'min_tokens': 0, 'max_tokens': 272000, 'input_price': .000005, 'output_price': .00003},
            {'min_tokens': 272000, 'max_tokens': None, 'input_price': .00001, 'output_price': .000045}]}}]}]}}
    result = sub2_catalog(raw, CFG)
    price = result['rows'][0]['pricing']
    assert result['modelCount'] == 1 and price['input'] == pytest.approx(.7)
    assert price['output'] == pytest.approx(4.2) and price['currency'] == 'USD'
    assert price['tiers'][1]['minInputTokens'] == 272001
    assert 'private' not in str(result) and 'account_secret' not in str(result)
    raw['data']['groups'][0]['peak_rate_enabled'] = True
    assert sub2_catalog(raw, CFG)['rows'][0]['pricing']['input'] is None
    for invalid in [None, float('nan'), -1, True]:
        item = copy.deepcopy(raw);item['data']['groups'][0].update(peak_rate_enabled=False, rate_multiplier=invalid)
        assert not sub2_catalog(item, CFG)['rows'][0]['pricing']['unitVerified']


def test_sidrune_uses_exact_group_membership_and_allowlist_without_inventing_recharge_prices():
    raw = {'code': 0, 'data': {'groups': [
        {'id': 1, 'name': 'Allowed', 'effective_rate_multiplier': .2, 'model_allowlist': {'enabled': True, 'models': ['m']}},
        {'id': 2, 'name': 'Excluded', 'model_allowlist': {'enabled': True, 'models': ['other']}}],
        'pricing': [{'name': 'm', 'group_ids': [1, 2, 3], 'input_price': .01}]}}
    result = sidrune_catalog(raw, CFG)
    assert len(result['rows']) == 1 and result['rows'][0]['cells'][:2] == ['m', 'Allowed']
    assert result['rows'][0]['pricing']['input'] is None


def test_rightcode_uses_effective_prices_and_excludes_unavailable_models():
    raw = {'upstreams': [{'name': 'Codex', 'official_currency': 'USD', 'models': [
        {'name': 'm', 'is_available': True, 'input_price': 5, 'effective_total_multiplier': '.4',
         'effective_price_config': {'input_price': '2', 'output_price': '12', 'cache_read_input_price': '.2'}},
        {'name': 'unavailable', 'is_available': False}]}]}
    result = rightcode_catalog(raw, CFG)
    price = result['rows'][0]['pricing']
    assert price['input'] == 2 and price['output'] == 12 and price['cache'] == .2
    assert result['modelIds'] == ['m']


def test_auralink_preserves_distinct_route_ids_for_duplicate_group_labels_and_excludes_paused():
    raw = {'currency': 'USD', 'models': [{'id': 'm', 'available': True, 'routes': [
        {'group_name': '分组', 'group_id': 'a', 'input_per_million': '.5', 'output_per_million': '2'},
        {'group_name': '分组', 'group_id': 'b', 'input_per_million': '.7', 'output_per_million': '3'}]},
        {'id': 'paused', 'available': False, 'routes': []}]}
    result = auralink_catalog(raw, CFG)
    assert result['modelIds'] == ['m'] and len(result['rows']) == 2
    assert len({r['cells'][1] for r in result['rows']}) == 2
    assert [r['pricing']['input'] for r in result['rows']] == [.5, .7]


def test_openox_excludes_pending_routes_and_does_not_invent_product_line_associations():
    raw = {'success': True, 'data': {'groups': [{'name': 'GPT', 'product_line': 'gpt'}, {'name': 'Claude', 'product_line': 'claude'}],
        'models': [{'model_id': 'm', 'product_line': 'gpt', 'status': 'enabled'},
                   {'model_id': 'pending', 'product_line': 'gpt', 'status': 'enabled', 'group_rates': {'pricing_pending': True}}]}}
    result = openox_catalog(raw, CFG)
    assert result['modelIds'] == ['m'] and result['rows'][0]['cells'][1] == 'GPT'
    assert result['rows'][0]['pricing']['input'] is None


def test_authenticated_catalog_reuses_remote_and_requires_matching_sub2_account():
    cfg = {**CFG, 'datasets': ['模型与报价'], 'pricingAdapter': 'Sub2API 登录模型广场', 'station': 'station-a', 'sourceAccount': 'account-a'}
    assert needs_account(cfg)
    with SessionLocal() as db:
        db.add(Record(id='account-a', module='station-source-accounts', name='a', status='启用',
                      data={'station': 'station-a', 'baseUrl': CFG['sourceBaseUrl'], 'adapter': 'New API'}));db.commit()
        with pytest.raises(HTTPException):
            account_binding(db, cfg)
    with pytest.raises(ValueError, match='需要绑定'):
        fetch_pricing(None, cfg)
    class Remote:
        def get(self, path):
            assert path == '/api/v1/model-plaza'
            return {'groups': [{'name': 'g', 'rate_multiplier': 1, 'models': [{'name': 'm', 'pricing': {'billing_mode': 'token', 'input_price': .000001, 'output_price': .000002}}]}]}
    assert fetch_pricing(None, cfg, Remote())['modelIds'] == ['m']


def test_new_api_login_preserves_group_metadata_in_authenticated_envelope(monkeypatch):
    # The HTTP transport is mocked; DNS must not depend on a local proxy.
    monkeypatch.setattr("app.testing.socket.getaddrinfo", lambda *args, **kwargs: [(2, 1, 6, "", ("93.184.216.34", 443))])
    from .test_station_source_auth import remote
    import httpx
    from .test_station_pricing import RAW
    instance, calls = remote(adapter='New API', session={'cookies': [{'name': 'session', 'value': 'test', 'path': '/'}], 'userId': 1},
                             handler=lambda req: httpx.Response(200, json=copy.deepcopy(RAW)))
    cfg = {**CFG, 'pricingAdapter': 'New API 登录报价', 'priceCurrency': 'USD', 'tokenPriceBase': 2}
    result = fetch_pricing(None, cfg, instance)
    assert result['rows'][0]['pricing']['input'] == pytest.approx(1.6)
    assert result['rows'][0]['cells'][1] == 'Pro' and len(calls) == 1


def test_aihubmix_collects_every_page_and_rejects_repeated_or_changed_totals():
    class Client:
        def __init__(self, duplicate=False, changed=False):
            self.calls=[];self.duplicate=duplicate;self.changed=changed
        def get(self, url):
            page = 1 if 'p=1&' in url else 0
            self.calls.append(page)
            rows=[{'model_id': 'm'+str(i)} for i in range(50)] if page==0 else [{'model_id': 'm0' if self.duplicate else 'm50'}]
            return {'success':True,'data':{'total':52 if page and self.changed else 51,'p':page,'num':50,'items':rows}}
    client=Client();result=aihubmix_catalog(client,CFG)
    assert client.calls==[0,1] and result['modelCount']==51 and result['modelIds'][-1]=='m50'
    for client in [Client(duplicate=True),Client(changed=True)]:
        with pytest.raises(ValueError):aihubmix_catalog(client,CFG)


def test_chatanywhere_retains_model_group_identity_without_guessing_currency():
    result=chatanywhere_catalog({'code':0,'data':{'modelGroups':[{'value':1,'label':'默认分组'}],
        'records':[{'model':'exact-api-id','modelGroup':1,'price':{'ratio':5,'prompt':.00001}}]}},CFG)
    assert result['modelIds']==['exact-api-id'] and result['rows'][0]['cells'][1]=='默认分组'
    assert not result['rows'][0]['pricing']['unitVerified']


def test_public_price_post_preserves_network_checks_and_does_not_follow_redirects(monkeypatch):
    import httpx
    from urllib.parse import urlparse
    from app import station_sources as sources
    monkeypatch.setattr(sources,'validate_target',lambda url:(urlparse(url),'93.184.216.34'))
    calls=[]
    def handler(request):
        calls.append(request)
        assert request.method=='POST' and request.content==b'{}' and 'authorization' not in request.headers
        return httpx.Response(200,json={'code':0,'data':{'records':[]}})
    client=sources.PublicSource(transport=httpx.MockTransport(handler))
    assert client.post('https://example.com/api/public/models/prices')['code']==0 and len(calls)==1
    client=sources.PublicSource(transport=httpx.MockTransport(lambda request:httpx.Response(302,headers={'Location':'https://other.example/prices'})))
    with pytest.raises(ValueError,match='重定向'):client.post('https://example.com/api/public/models/prices')


@pytest.mark.parametrize('raw', [{'code': 1, 'data': {}}, {'success': False}, {'groups': []}])
def test_invalid_or_empty_catalog_fails_to_preserve_last_snapshot(raw):
    with pytest.raises(ValueError):
        sub2_catalog(raw, CFG)
