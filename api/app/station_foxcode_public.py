"""Public Foxcode square configuration, nominal credit prices and Kuma checks."""
from .channel_history import observation
from .station_catalog_adapters import Catalog, array, number

PRICING_ADAPTER = 'Foxcode 公开模型广场'
STATUS_ADAPTER = 'Foxcode 公开渠道监控'
CONFIG_PATH = '/api/system-config/public/model_square_config'


def channel_config(raw):
    from .station_sources import success, plain
    data = success(raw)
    cfg = data.get('config') if isinstance(data, dict) else None
    if not isinstance(cfg, dict) or cfg.get('schemaVersion') != 1 or not cfg.get('page', {}).get('enabled'):
        raise ValueError('Foxcode 公开模型广场配置无效，保留上次资料')
    active = {r.get('key') for r in array(cfg.get('groups'), 100) if r.get('enabled') is not False}
    rows, seen = [], set()
    for item in array(cfg.get('channels'), 300):
        key = item.get('key')
        if not isinstance(key, str) or not key or key in seen:
            raise ValueError('Foxcode 线路标识缺失或重复')
        seen.add(key)
        if item.get('enabled') is False:
            continue
        if item.get('groupOverrides'):
            raise ValueError('Foxcode 线路覆盖配置变化，保留上次资料待核对')
        memberships = item.get('groupKeys') or [item.get('groupKey') or item.get('group')]
        if not isinstance(memberships, list) or not any(g in active for g in memberships):
            continue
        models = item.get('models')
        if not isinstance(models, list) or len(models) > 2000 or any(not isinstance(m, str) or not m.strip() for m in models) or len(set(models)) != len(models):
            raise ValueError('Foxcode 准确型号列表无效')
        label = plain(item.get('name') or item.get('label') or key, 180)
        if not label or not models:
            raise ValueError('Foxcode 已开放线路缺少名称或型号')
        multiplier = number(item.get('quotaMultiplier'))
        if multiplier is None or multiplier == 0:
            raise ValueError('Foxcode 线路额度倍率无效')
        rows.append({'key': key, 'name': label, 'models': [m.strip() for m in models],
                     'quotaMultiplier': multiplier, 'rateLabel': plain(str(item.get('rateLabel') or ''), 120),
                     'rmbRateLabel': plain(str(item.get('rmbRateLabel') or ''), 180),
                     'monitorId': str(item['uptimeMonitorId']) if item.get('uptimeMonitorId') is not None else '',
                     'platform': item.get('group') or item.get('groupKey') or ''})
    if not rows:
        raise ValueError('Foxcode 没有公开的已开放线路，保留上次资料')
    names = [r['name'] for r in rows]
    for row in rows:
        if names.count(row['name']) > 1:
            row['name'] += ' [' + row['key'] + ']'
    return rows


def parse_catalog(config, raw, cfg):
    from .station_sources import success
    from .station_pricing import fmt
    data = success(raw)
    pricing = data.get('pricing') if isinstance(data, dict) else None
    if not isinstance(pricing, dict) or len(pricing) > 10000:
        raise ValueError('Foxcode 模型标价格式无效，保留上次资料')
    out = Catalog(cfg, '/api/model-pricing', '/model-square')
    for channel in channel_config(config):
        for model in channel['models']:
            out.add(model, channel['name'], mode='credit-reference',
                    note='来源模型广场的美元计费标价；额度倍率及充值兑换另算，不冒充实付美元价格参与估算。')
            row = out.rows[-1]
            row['cells'][2] = channel['rateLabel'] or '—'
            row['pricing'].update(sourceChannelId=channel['key'], sourceQuotaMultiplier=channel['quotaMultiplier'],
                                  sourceRmbRateLabel=channel['rmbRateLabel'])
            value = pricing.get(model)
            if value is None:
                row['cells'][3] = '暂未公开标价'
                continue
            if not isinstance(value, dict) or type(value.get('times')) is not bool:
                raise ValueError('Foxcode 模型计费类型变化，保留上次资料')
            keys = ['perCall'] if value['times'] else ['input', 'output', 'cacheWrite', 'cacheRead']
            amounts = {key: number(value.get(key)) for key in keys}
            if any(amount is None for amount in amounts.values()):
                raise ValueError('Foxcode 模型标价数值无效')
            row['pricing']['referencePrices'] = {'currency': 'USD', 'unit': '次' if value['times'] else '百万 Token', **amounts}
            row['cells'][3] = ('计费标价 $' + fmt(amounts['perCall']) + '/次' if value['times'] else
                               '计费标价 $' + fmt(amounts['input']) + ' / $' + fmt(amounts['output']) + ' · /M')
            if not value['times']:
                row['cells'][4] = '计费标价 $' + fmt(amounts['cacheRead']) + '/M'
    result = out.finish()
    result['warnings'] = ['官网表为计费美元标价，实际成本与额度倍率、充值兑换有关，未作为实付金额估算']
    return result


def fetch_catalog(client, cfg):
    base = cfg['sourceBaseUrl']
    return parse_catalog(client.get(base + CONFIG_PATH), client.get(base + '/api/model-pricing'), cfg)


def parse_status(raw, config, cfg):
    from .station_sources import success, stamp, plain
    from .station_public_adapters import snapshot
    data = success(raw)
    groups, heartbeat = (data.get('status') or {}).get('publicGroupList'), data.get('heartbeat') or {}
    beats = heartbeat.get('heartbeatList')
    if not isinstance(beats, dict):
        raise ValueError('Foxcode 缺少公开心跳历史，保留上次资料')
    mappings = {r['monitorId']: r for r in channel_config(config) if r['monitorId']}
    states = {0: '异常', 1: '正常', 2: '等待中', 3: '维护中'}
    rows, seen = [], set()
    for group in array(groups, 100):
        for monitor in array(group.get('monitorList'), 200):
            identity = str(monitor.get('id') or '')
            if not identity or identity in seen:
                raise ValueError('Foxcode 监测标识缺失或重复')
            seen.add(identity)
            samples = []
            for point in array(beats.get(identity, []), 2000):
                at = stamp(point.get('time'))
                if at and (item := observation(at.isoformat(), states.get(point.get('status'), '未知'), latencyMs=number(point.get('ping')))):
                    samples.append(item)
            samples.sort(key=lambda p: p['at'])
            latest = samples[-1] if samples else None
            source = mappings.get(identity)
            name = source['name'] if source else plain(str(monitor.get('name') or ''), 180)
            ratio = number((heartbeat.get('uptimeList') or {}).get(identity + '_24'))
            rows.append({'id': 'fox-kuma:' + identity, 'name': name, 'group': name,
                         'platform': source['platform'] if source else '', 'modelIds': [],
                         'status': latest['status'] if latest else '未核验', 'reportedStatus': latest['status'] if latest else '未知',
                         'heartbeatAt': latest['at'] if latest else '', 'history': samples,
                         'uptime24h': round(ratio * 100, 3) if ratio is not None and ratio <= 1 else None,
                         'note': '官网 Kuma 真实心跳（UTC）；仅此线路监控，未披露被测API型号，不赋予全部型号监测结论。'})
    if not rows or not any(r['history'] for r in rows):
        raise ValueError('Foxcode 未返回有效监控，保留上次资料')
    return {**snapshot(cfg, rows), 'sourceUrl': cfg['sourceBaseUrl'] + '/status',
            'supportedRanges': ['24h'], 'historyCoverage': 'source-samples', 'heartbeatMaxAgeSeconds': 900}


def channels(client, cfg):
    base = cfg['sourceBaseUrl']
    return parse_status(client.get(base + '/api/uptime/status'), client.get(base + CONFIG_PATH), cfg)
