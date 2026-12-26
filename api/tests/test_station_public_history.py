from datetime import timedelta, timezone

import pytest

from app.models import now
from app.station_public_history import relaypulse_channels, muyuan_channels


def test_relaypulse_imports_only_the_linked_provider_and_does_not_invent_group_success():
    instant = (now() - timedelta(minutes=2)).replace(tzinfo=timezone.utc)
    layer = {'model': 'display-name', 'request_model': 'exact-api-id',
             'current_status': {'status': 1, 'timestamp': instant.timestamp()},
             'timeline': [{'timestamp': instant.timestamp(), 'status': 1, 'availability': 100, 'latency': 1234}]}
    class Client:
        def get(self, url):
            assert url == 'https://status.example/api/status'
            return {'meta': {'period': '24h'}, 'groups': [
                {'provider_slug': 'aicodemirror', 'service': 'cc', 'channel': 'Official', 'current_status': 1, 'layers': [layer]},
                {'provider_slug': 'other', 'channel': 'Other', 'layers': [layer]}]}
    result = relaypulse_channels(Client(), {'statusAdapter': 'AICodeMirror 公开监测', 'statusPageUrl': 'https://status.example', 'sourceBaseUrl': 'https://provider.example'})
    assert len(result['channels']) == len(result['modelChannels']) == 1
    assert result['modelChannels'][0]['modelIds'] == ['exact-api-id']
    assert result['modelChannels'][0]['windows']['24h']['history'][0]['latencyMs'] == 1234
    assert 'successRate' not in result['channels'][0]['history'][0]
    assert result['channels'][0]['heartbeatAt']


def test_muyuan_retains_empty_buckets_unknown_and_does_not_fill_future_time():
    instant = (now() - timedelta(minutes=2)).replace(tzinfo=timezone.utc).isoformat()
    earlier = (now() - timedelta(minutes=17)).replace(tzinfo=timezone.utc).isoformat()
    future = (now() + timedelta(hours=1)).replace(tzinfo=timezone.utc).isoformat()
    class Client:
        def get(self, url):
            assert url == 'https://provider.example/api/status/groups'
            return {'window': '24h', 'bucketSeconds': 900, 'groups': [{'slug': 'gpt', 'name': 'Public GPT', 'models': [
                {'model': 'exact-model', 'summary': {'requests': 10, 'successRate': 90},
                 'buckets': [{'start': earlier, 'requests': 0, 'successRate': 100},
                             {'start': instant, 'requests': 10, 'successRate': 90},
                             {'start': future, 'requests': 10, 'successRate': 100}]}]}]}
    result = muyuan_channels(Client(), {'statusAdapter': '慕鸢公开状态', 'sourceBaseUrl': 'https://provider.example'})
    model = result['modelChannels'][0]
    points = model['windows']['24h']['history']
    assert len(points) == 2 and points[0]['status'] == '未知' and 'successRate' not in points[0]
    assert 0 < points[1]['seconds'] < 180 and model['windows']['24h']['successRate'] == 90
    assert model['reportedStatus'] == '性能下降' and model['modelIds'] == ['exact-model']
    assert 'successRate' not in result['channels'][0]['history'][1]


@pytest.mark.parametrize('adapter', [relaypulse_channels, muyuan_channels])
def test_no_valid_provider_records_fail_instead_of_overwriting_existing_snapshot(adapter):
    class Client:
        def get(self, url):
            return {'meta': {'period': '24h'}, 'window': '24h', 'bucketSeconds': 900, 'groups': []}
    with pytest.raises(ValueError, match='保留上次资料'):
        adapter(Client(), {'statusAdapter': 'test', 'sourceBaseUrl': 'https://example.com', 'statusPageUrl': 'https://example.com'})
