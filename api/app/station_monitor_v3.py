"""Authorized Sub2API V3 observations, retaining source display semantics."""
from datetime import timezone

from .channel_history import STATES, observation
from .models import now

ADAPTER = 'Sub2API 渠道监控 V3'


def channel_rows(remote, cfg):
    from .station_source_adapters import expiry, number
    from .station_sources import plain, stamp

    data = remote.get('/api/v1/channel-monitors/v3?range=3h&timezone=Asia%2FShanghai')
    items = data.get('items') if isinstance(data, dict) else None
    if not isinstance(items, list) or len(items) > 200 or data.get('range') != '3h':
        raise ValueError('V3 监控列表或统计周期无效，保留上次记录')
    current, rows, seen = now().replace(tzinfo=timezone.utc), [], set()
    for item in items:
        if not isinstance(item, dict) or type(item.get('id')) != int or item['id'] in seen:
            raise ValueError('V3 监控项缺少标识或重复，保留上次记录')
        seen.add(item['id'])
        summary = item.get('window_summary') or {}
        if not isinstance(summary, dict): raise ValueError('V3 历史格式无效')
        entries, buckets = summary.get('entries') or [], summary.get('buckets') or []
        if not isinstance(entries, list) or len(entries) > 2000 or not isinstance(buckets, list) or len(buckets) > 500:
            raise ValueError('V3 历史样本数量或格式无效')
        samples = list(entries)
        for bucket in buckets:
            values = bucket.get('points') if isinstance(bucket, dict) else None
            if values is None: continue
            if not isinstance(values, list) or len(values) > 2000: raise ValueError('V3 时间桶样本无效')
            samples.extend(values)
            if len(samples) > 10000: raise ValueError('V3 历史样本超过上限')
        points = {}
        for sample in samples:
            if not isinstance(sample, dict): raise ValueError('V3 历史样本格式无效')
            # V3 distinguishes response duration from the status shown to users.
            point = observation(sample.get('checked_at'), sample.get('display_status') or sample.get('status'),
                                latencyMs=number(sample.get('latency_ms')))
            if point: points[point['at']] = point
        history = [points[k] for k in sorted(points)]
        at = stamp(item.get('last_checked_at'))
        reported = STATES.get(item.get('current_display_status') or item.get('primary_status'), '未知')
        max_age = number(item.get('stale_after_seconds'), low=1, high=86400) or 900
        fresh = at is not None and -60 <= (current - at).total_seconds() <= max_age
        group = plain(str(item.get('group_name') or item.get('name') or '未命名渠道'), 180)
        model = plain(str(item.get('primary_model') or ''), 180)
        rows.append({'id': 'v3:' + str(item['id']), 'name': plain(str(item.get('name') or group), 180),
                     'group': group, 'platform': plain(str(item.get('provider') or ''), 180),
                     'modelIds': [model] if model else [], 'scope': 'primary-model-probe',
                     'reportedStatus': reported, 'status': reported if fresh else '未核验',
                     'heartbeatAt': at.isoformat() if at else '', 'heartbeatMaxAgeSeconds': max_age,
                     'latencyMs': number(item.get('primary_latency_ms')), 'history': history,
                     'note': '站方V3监控，采用来源显示状态；仅记录实际样本，非本站Key实测，不推算全组可用率'})
    return {'sourceType': ADAPTER, 'sourceUrl': cfg['sourceBaseUrl'] + '/monitor',
            'channels': rows, 'modelChannels': [], 'collectedAt': now().isoformat(), 'expiresAt': expiry(cfg),
            'sourceRange': '3h', 'historyWarnings': [] if rows else ['来源未返回V3监测项，不能确认渠道状态']}
