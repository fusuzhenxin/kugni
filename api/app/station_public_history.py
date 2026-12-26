"""Provider-linked status feeds. Missing samples remain unknown."""
from datetime import timezone

from .channel_history import observation
from .models import now
from .station_catalog_adapters import array, number

ADAPTERS = ['AICodeMirror 公开监测', '慕鸢公开状态']


def bounded_seconds(at, seconds):
    from .station_sources import stamp
    instant = stamp(at)
    if not instant:
        return None
    return min(seconds, max(0, (now().replace(tzinfo=timezone.utc) - instant).total_seconds()))


def result(cfg, groups, models, source):
    from .station_public_adapters import snapshot
    if not groups or not models:
        raise ValueError('公开状态页没有当前站点的有效监测，保留上次资料')
    output = snapshot(cfg, groups, models)
    output.update(sourceUrl=source, historyCoverage='24h', supportedRanges=['24h'], heartbeatMaxAgeSeconds=900)
    return output


def relaypulse_channels(client, cfg):
    from .station_sources import plain
    from .station_public_adapters import epoch
    base = cfg['statusPageUrl'].rstrip('/')
    data = client.get(base + '/api/status')
    if (data.get('meta') or {}).get('period') != '24h':
        raise ValueError('公开监测周期已变化，未当作24小时历史')
    states = {1: '正常', 2: '性能下降', 0: '异常'}
    groups, models = [], []
    for group in array(data.get('groups'), 300):
        # The linked page is an aggregator. Never import another provider's rows.
        if group.get('provider_slug') != 'aicodemirror':
            continue
        service = plain(str(group.get('service') or ''), 60)
        name = plain(str(group.get('channel') or ''), 160)
        label = name + (' · ' + service if service else '')
        key = 'aicodemirror:' + service + ':' + name
        latest, aggregate = '', {}
        for layer in array(group.get('layers'), 100):
            model = plain(str(layer.get('request_model') or layer.get('model') or ''), 180)
            if not model:
                raise ValueError('公开监测缺少精确型号')
            points = []
            for item in array(layer.get('timeline') or [], 2000):
                at = epoch(item.get('timestamp'))
                state = states.get(item.get('status'), '未知')
                rate = number(item.get('availability'))
                point = observation(at, state, latencyMs=number(item.get('latency')),
                                    successRate=rate if state != '未知' and rate is not None and rate <= 100 else None)
                if point:
                    points.append(point)
                    rank = {'未知': 0, '正常': 1, '性能下降': 2, '异常': 3}
                    old = aggregate.get(point['at'])
                    if not old or rank[point['status']] > rank[old['status']]:
                        aggregate[point['at']] = {'at': point['at'], 'status': point['status']}
            current = layer.get('current_status') or {}
            at = epoch(current.get('timestamp'))
            reported = states.get(current.get('status'), '未知')
            latest = max(latest, at)
            row = {'id': key + ':' + model, 'name': label, 'group': label, 'modelIds': [model],
                   'status': reported, 'reportedStatus': reported, 'heartbeatAt': at,
                   'windows': {'24h': {'history': points}},
                   'note': '官网链接的监测站真实采样；仅此型号与渠道，缺失样本不补造正常记录'}
            models.append(row)
        groups.append({'id': key, 'name': label, 'group': label, 'modelIds': [],
                       'status': states.get(group.get('current_status'), '未知'),
                       'reportedStatus': states.get(group.get('current_status'), '未知'),
                       'heartbeatAt': latest, 'history': [aggregate[t] for t in sorted(aggregate)],
                       'note': '同时间点取已知型号的最差状态，不代表全组成功率；逐型号历史请切换型号查看'})
    return result(cfg, groups, models, base)


def rate_state(item):
    count, rate = number(item.get('requests')), number(item.get('successRate'))
    if not count or rate is None or rate > 100:
        return '未知', None
    return ('正常' if rate == 100 else '异常' if rate == 0 else '性能下降'), rate


def muyuan_channels(client, cfg):
    from .station_sources import plain
    base = cfg['sourceBaseUrl']
    data = client.get(base + '/api/status/groups')
    seconds = number(data.get('bucketSeconds'))
    if data.get('window') != '24h' or seconds is None or not 1 <= seconds <= 86400:
        raise ValueError('慕鸢公开状态周期或采样精度无效')
    groups, models = [], []
    ranks = {'未知': 0, '正常': 1, '性能下降': 2, '异常': 3}
    for group in array(data.get('groups'), 300):
        name = plain(str(group.get('name') or ''), 180)
        key = 'muyuan:' + plain(str(group.get('slug') or ''), 180)
        aggregated, last = {}, ''
        for model in array(group.get('models'), 500):
            identity = plain(str(model.get('model') or ''), 180)
            if not identity or not name:
                raise ValueError('慕鸢状态缺少精确型号或分组')
            points = []
            for bucket in array(model.get('buckets') or [], 2000):
                state, rate = rate_state(bucket)
                duration = bounded_seconds(bucket.get('start'), seconds)
                point = observation(bucket.get('start'), state, seconds=duration,
                                    successRate=rate, latencyMs=number(bucket.get('ttftMs'))) if duration else None
                if point:
                    points.append(point)
                    old = aggregated.get(point['at'])
                    if not old or ranks[point['status']] > ranks[old['status']]:
                        aggregated[point['at']] = {k: point[k] for k in ['at', 'status', 'seconds'] if k in point}
            state, rate = rate_state(model.get('summary') or {})
            heartbeat = max((p['at'] for p in points if p['status'] != '未知'), default='')
            last = max(last, heartbeat)
            models.append({'id': key + ':' + identity, 'name': name, 'group': name, 'modelIds': [identity],
                           'status': state, 'reportedStatus': state, 'heartbeatAt': heartbeat,
                           'windows': {'24h': {'history': points, 'successRate': rate}},
                           'note': '站方近24小时调用成功率与真实时间桶；仅已公开的型号，不将空样本视为正常'})
        history = [aggregated[t] for t in sorted(aggregated)]
        state = history[-1]['status'] if history else '未知'
        groups.append({'id': key, 'name': name, 'group': name, 'modelIds': [], 'status': state,
                       'reportedStatus': state, 'heartbeatAt': last, 'history': history,
                       'note': '同时间桶取已知型号的最差状态，不代表全站可用率；只包含来源公开的型号'})
    return result(cfg, groups, models, base + '/status')
