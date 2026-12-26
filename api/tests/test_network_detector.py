import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import network_detector as nd
from app.main import app


@pytest.mark.parametrize('value', ['127.0.0.1', '10.1.2.3', '192.168.1.2', '169.254.169.254', '100.64.1.2', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '224.0.0.1', 'https://example.com', '8.8.8.8/path'])
def test_only_public_address_lookup(value):
    with pytest.raises(HTTPException):
        nd.public_ip(value)


def test_masking_and_official_region_rules():
    assert nd.mask_ip('8.8.4.4') == '8.8.*.*'
    assert nd.mask_ip('2001:4860:4860::8888') == '2001:4860:4860:…'
    assert nd.supported_region('US') is True
    assert nd.supported_region('CN') is False
    assert nd.supported_region('PR') is True
    assert nd.supported_region('UA') is None
    assert nd.supported_region('') is None


def test_no_spoofed_forwarded_ip_and_no_private_lookup(client, monkeypatch):
    async def unexpected(_):
        pytest.fail('Private or spoofed address must not reach a provider')
    monkeypatch.setattr(nd, 'lookup_evidence', unexpected)
    response = client.get('/api/v1/network/inspect/', headers={'X-Forwarded-For': '8.8.8.8', 'X-Real-IP': '8.8.8.8'})
    assert response.status_code == 200
    assert response.json()['status'] == 'unknown'
    assert response.json()['ip'] is None
    assert response.headers['cache-control'] == 'no-store'
    assert client.get('/api/v1/network/lookup/?ip=127.0.0.1').status_code == 422


def test_provider_fallback_missing_flags_and_cache(client, monkeypatch):
    original = httpx.AsyncClient
    calls = []
    def response(request):
        calls.append(str(request.url))
        if request.url.host in ['api.ipapi.is', 'api.ipquery.io']:
            return httpx.Response(429, json={'error': 'rate limit'})
        assert request.url.host == 'ipwho.is' and request.url.path == '/8.8.4.4'
        return httpx.Response(200, json={'success': True, 'ip': '8.8.4.4', 'country': 'United States', 'country_code': 'US', 'connection': {'asn': 15169, 'isp': 'Example'}, 'timezone': {'id': 'America/Los_Angeles'}})
    nd._cache.clear()
    monkeypatch.setattr(nd.httpx, 'AsyncClient', lambda **kwargs: original(transport=httpx.MockTransport(response), **kwargs))
    first = client.get('/api/v1/network/lookup/?ip=8.8.4.4')
    assert first.status_code == 200
    data = first.json()
    assert data['supportedRegion'] is True
    assert all(v is None for v in data['flags'].values())
    assert data['sources'] == [{'name': 'ipquery.io', 'status': 'unavailable'}, {'name': 'ipapi.is', 'status': 'unavailable'}, {'name': 'ipwho.is', 'status': 'ok'}]
    second = client.get('/api/v1/network/lookup/?ip=8.8.4.4')
    assert second.json()['cached'] is True
    assert len(calls) == 3


def test_current_free_provider_schema_and_partial_risk_flags(client, monkeypatch):
    original = httpx.AsyncClient
    nd._cache.clear()
    def response(request):
        assert request.url.host == 'api.ipquery.io'
        return httpx.Response(200, json={'ip': '8.8.8.8', 'isp': {'asn': 'AS15169', 'org': 'Google LLC'}, 'location': {'country': 'United States', 'country_code': 'US', 'timezone': 'America/Los_Angeles'}, 'risk': {'is_vpn': False, 'is_datacenter': True, 'is_proxy': False, 'is_tor': False}})
    monkeypatch.setattr(nd.httpx, 'AsyncClient', lambda **kwargs: original(transport=httpx.MockTransport(response), **kwargs))
    data = client.get('/api/v1/network/lookup/?ip=8.8.8.8').json()
    assert data['sources'] == [{'name': 'ipquery.io', 'status': 'ok'}]
    assert data['asn'] == '15169' and data['supportedRegion'] is True
    assert data['flags']['datacenter'] is True
    assert data['flags']['vpn'] is False
    assert data['flags']['abuser'] is None


def test_ipapi_basic_free_schema_has_no_invented_classifications():
    data = nd.normalize('8.8.8.8', {'ip': '8.8.8.8', 'company': 'Google LLC', 'asn': 'AS15169 Google LLC', 'country': 'United States', 'timezone': 'America/Los_Angeles'}, 'ipapi.is')
    assert data['organization'] == 'Google LLC'
    assert data['timezone'] == 'America/Los_Angeles'
    assert all(v is None for v in data['flags'].values())


def test_mismatched_provider_cannot_be_used(client, monkeypatch):
    original = httpx.AsyncClient
    nd._cache.clear()
    monkeypatch.setattr(nd.httpx, 'AsyncClient', lambda **kwargs: original(transport=httpx.MockTransport(lambda req: httpx.Response(200, json={'ip': '1.1.1.1', 'location': {'country_code': 'US'}, 'country_code': 'US'})), **kwargs))
    response = client.get('/api/v1/network/lookup/?ip=8.8.8.8')
    assert response.status_code == 200
    assert response.json()['status'] == 'unknown'
    assert response.json()['countryCode'] is None


def test_terminal_text_masks_by_default(monkeypatch):
    async def evidence(ip):
        return {'ip': ip, 'status': 'ok', 'country': 'US', 'organization': 'Fixture'}
    monkeypatch.setattr(nd, 'lookup_evidence', evidence)
    with TestClient(app, client=('8.8.8.8', 50000)) as client:
        response = client.get('/api/v1/network/inspect/?format=text')
        assert '8.8.*.*' in response.text and '8.8.8.8' not in response.text
        assert 'does not test Claude API' in response.text


def test_no_network_before_explicit_inspection(client):
    response = client.get('/api/v1/network/ping/')
    assert response.json() == {'status': 'ok'}
    catalog = client.get('/api/v1/public/catalog/').json()
    assert any(r['path'] == '/tools/claude-environment-check' and r['index'] for r in catalog['routes'])
    sitemap = client.get('/api/v1/public/sitemap/').json()
    assert '/tools/claude-environment-check/' in str(sitemap)
