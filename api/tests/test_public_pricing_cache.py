import json
from concurrent.futures import ThreadPoolExecutor
from threading import Event

from app.public_pricing_cache import PricingSnapshotCache


def test_concurrent_public_requests_share_serialized_snapshot_without_rebuilding():
    cache = PricingSnapshotCache()
    started, release = Event(), Event()
    builds = []
    def build():
        builds.append(1)
        started.set()
        assert release.wait(5)
        return {'source': [{'name': '公开报价', 'rows': list(range(1000))}]}
    with ThreadPoolExecutor(max_workers=6) as pool:
        first = pool.submit(cache.response, False, build)
        assert started.wait(5)
        rest = [pool.submit(cache.response, False, build) for _ in range(5)]
        release.set()
        responses = [first.result()] + [r.result() for r in rest]
    assert builds == [1]
    assert all(r.status_code == 200 and r.body == responses[0].body for r in responses)
    assert json.loads(responses[0].body)['source'][0]['name'] == '公开报价'
    assert all(r.headers['content-type'] == 'application/json' for r in responses)
    responses[0].headers['test-header'] = 'isolated'
    assert 'test-header' not in responses[1].headers


def test_summary_is_separate_and_changes_are_visible_on_invalidation_or_expiry():
    clock = [0]
    cache = PricingSnapshotCache(ttl=30, clock=lambda: clock[0])
    current = {'version': 1}
    full = lambda: dict(current, kind='full')
    summary = lambda: dict(current, kind='summary')
    assert json.loads(cache.response(False, full).body)['kind'] == 'full'
    assert json.loads(cache.response(True, summary).body)['kind'] == 'summary'
    current['version'] = 2
    assert json.loads(cache.response(False, full).body)['version'] == 1
    clock[0] = 30
    assert json.loads(cache.response(False, full).body)['version'] == 2
    current['version'] = 3
    cache.clear()
    assert json.loads(cache.response(False, full).body)['version'] == 3
    assert json.loads(cache.response(True, summary).body)['version'] == 3


def test_failed_snapshot_is_retried_and_never_cached_as_success():
    cache = PricingSnapshotCache()
    def fail():
        raise RuntimeError('source unavailable')
    import pytest
    with pytest.raises(RuntimeError):
        cache.response(False, fail)
    assert json.loads(cache.response(False, lambda: {'source': []}).body) == {'source': []}
