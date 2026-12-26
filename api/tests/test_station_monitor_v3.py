from copy import deepcopy
from datetime import timedelta, timezone

import pytest

from app.models import now
from app.station_channel_adapters import channel_rows

CFG = {'statusAdapter': 'Sub2API 渠道监控 V3', 'sourceBaseUrl': 'https://example.com', 'interval': 30}


def fixture():
    at = (now().replace(tzinfo=timezone.utc) - timedelta(minutes=1)).isoformat()
    sample = {'checked_at': at, 'status': 'degraded', 'display_status': 'operational', 'latency_ms': 42000}
    item = {'id': 1, 'name': 'Displayed channel', 'group_name': 'Exact group', 'provider': 'openai',
            'primary_model': 'gpt-exact', 'primary_status': 'degraded', 'primary_latency_ms': 42000,
            'current_display_status': 'operational', 'last_checked_at': at, 'stale_after_seconds': 300,
            'window_summary': {'count': 100, 'entries': [sample], 'buckets': [{'points': [deepcopy(sample)]}]}}
    return {'range': '3h', 'items': [item]}


class Remote:
    def __init__(self, data): self.data = data
    def get(self, path):
        assert path == '/api/v1/channel-monitors/v3?range=3h&timezone=Asia%2FShanghai'
        return self.data


def test_v3_uses_real_deduplicated_points_and_source_display_status():
    result = channel_rows(Remote(fixture()), CFG)
    row = result['channels'][0]
    assert row['group'] == 'Exact group' and row['modelIds'] == ['gpt-exact']
    assert row['status'] == row['reportedStatus'] == '正常'
    assert len(row['history']) == 1 and row['history'][0]['status'] == '正常'
    assert row['latencyMs'] == row['history'][0]['latencyMs'] == 42000
    assert 'successRate' not in row and 'uptime7d' not in row
    assert result['sourceRange'] == '3h' and result['modelChannels'] == []


def test_v3_source_freshness_threshold_does_not_turn_stale_channels_green():
    data = fixture(); data['items'][0]['last_checked_at'] = (now()-timedelta(minutes=6)).isoformat()+'Z'
    row = channel_rows(Remote(data), CFG)['channels'][0]
    assert row['status'] == '未核验' and row['reportedStatus'] == '正常'


def test_v3_missing_history_does_not_fabricate_checks_or_availability():
    data=fixture(); data['items'][0]['window_summary'] = {'count': 100, 'buckets': [{'status': 'operational'}]}
    row=channel_rows(Remote(data), CFG)['channels'][0]
    assert row['history'] == [] and 'successRate' not in row


@pytest.mark.parametrize('kind', ['duplicate', 'wrong-range', 'invalid-samples'])
def test_v3_malformed_response_rejected_before_replacing_snapshot(kind):
    data=fixture()
    if kind=='duplicate': data['items'].append(deepcopy(data['items'][0]))
    if kind=='wrong-range': data['range']='24h'
    if kind=='invalid-samples': data['items'][0]['window_summary']['entries']={'bad':'value'}
    with pytest.raises(ValueError): channel_rows(Remote(data), CFG)
