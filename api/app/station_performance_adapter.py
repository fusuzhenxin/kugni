"""The New API model plaza's own 24h request metrics and hourly observations."""
from datetime import timedelta, timezone
from urllib.parse import urlencode

import httpx
from fastapi import HTTPException

from .channel_history import observation
from .models import now
from .station_catalog_adapters import array, number

ADAPTER = 'New API 模型性能'
AUTH_ADAPTER = 'New API 登录模型性能'
LEGACY_ADAPTER = 'New API 模型性能（兼容版）'


def positive(value):
    value = number(value)
    return value if value is not None and value > 0 else None


def rate(value):
    value = number(value)
    return value if value is not None and value <= 100 else None


def state(value):
    return '未知' if value is None else '正常' if value == 100 else '异常' if value == 0 else '性能下降'


def metrics(data):
    return {'successRate': rate(data.get('success_rate')), 'avgLatencyMs': positive(data.get('avg_latency_ms')),
            'avgTps': positive(data.get('avg_tps')), 'avgTtftMs': positive(data.get('avg_ttft_ms'))}


def points(values, start, end):
    from .station_public_adapters import epoch
    from .station_sources import stamp
    output = []
    for item in array(values or [], 2000):
        at = epoch(item.get('ts'));instant = stamp(at)
        if not instant or instant < start:
            continue
        seconds = min(3600, max(0, (end - instant).total_seconds()),
                      max(0, (now().replace(tzinfo=timezone.utc) - instant).total_seconds()))
        if not seconds:
            continue
        value = metrics(item)
        point = observation(at, state(value['successRate']), seconds=seconds,
                            successRate=value['successRate'], latencyMs=value['avgLatencyMs'],
                            tps=value['avgTps'], ttftMs=value['avgTtftMs'])
        if point:
            output.append(point)
    return sorted(output, key=lambda p: p['at'])


def model_row(model, group, data, history, scope):
    value = metrics(data)
    return {'id': 'perf:' + scope + ':' + model + ':' + group, 'name': group, 'group': group,
            'modelIds': [model], 'scope': scope, 'status': state(value['successRate']),
            'reportedStatus': state(value['successRate']), 'heartbeatAt': history[-1]['at'] if history else '',
            'timeBasis': 'hour-bucket-start', **value,
            'windows': {'24h': {'history': history, 'successRate': value['successRate']}},
            'note': '来源24小时调用统计，排除业务拒绝并包含当前小时；时间为统计桶起始，非实时心跳。'
                    + ('此型号跨全部分组汇总，不代表具体分组。' if scope == 'model-summary' else '仅此准确型号与分组。')}


def performance_channels(client, cfg, remote=None):
    from .station_sources import success, plain, stamp, error_text
    from .station_public_adapters import snapshot, epoch
    known = set(cfg.get('_monitorModelIds') or [])
    if not known:
        raise ValueError('请先同步准确模型目录，再采集型号性能')
    base = cfg['sourceBaseUrl']
    legacy = cfg.get('statusAdapter') == LEGACY_ADAPTER
    if cfg.get('statusAdapter') == AUTH_ADAPTER and remote is None:
        raise ValueError('登录模型性能需要绑定同站点 New API 采集账号')
    fetch = (lambda path: remote.get(path, envelope=True)) if cfg.get('statusAdapter') == AUTH_ADAPTER else (lambda path: client.get(base + path))
    data = success(fetch('/api/perf-metrics/summary?hours=24'))
    if not isinstance(data, dict):
        raise ValueError('模型性能汇总结构无效，保留上次记录')
    start, end = stamp(epoch(data.get('window_start'))), stamp(epoch(data.get('window_end')))
    if not start or not end or end <= start or (end - start).total_seconds() > 90000:
        if not legacy or data.get('window_start') is not None or data.get('window_end') is not None:
            raise ValueError('模型性能统计周期无效，未当作24小时结果')
        end = now().replace(tzinfo=timezone.utc)
        start = end - timedelta(hours=24)
    summaries, models, groups, warnings = {}, [], {}, []
    for item in array(data.get('models'), 10000):
        model = item.get('model_name')
        if not isinstance(model, str) or not model or model in summaries:
            raise ValueError('模型性能缺少精确型号或存在重复')
        summaries[model] = item
        if model not in known:
            continue
        history = points(item.get('recent_success_series') or (data.get('recent_success_series') or {}).get(model) or [], start, end)
        models.append(model_row(model, '模型汇总（跨分组）', item, history, 'model-summary'))
        try:
            detail = success(fetch('/api/perf-metrics?' + urlencode({'model': model, 'hours': 24})))
            if not isinstance(detail, dict) or detail.get('model_name') != model:
                raise ValueError('型号详情与请求的 API ID 不一致')
            detail_start, detail_end = stamp(epoch(detail.get('window_start'))), stamp(epoch(detail.get('window_end')))
            if legacy and detail.get('window_start') is None and detail.get('window_end') is None:
                detail_start, detail_end = start, end
            if not detail_start or not detail_end or not 0 < (detail_end - detail_start).total_seconds() <= 90000:
                raise ValueError('型号性能统计窗口无效')
            if abs((detail_end - end).total_seconds()) > 3600:
                raise ValueError('型号性能统计时间与汇总不一致')
            seen, detail_rows = set(), []
            for item in array(detail.get('groups'), 300):
                name = plain(str(item.get('group') or ''), 180)
                if not name or name in seen:
                    raise ValueError('型号性能分组名称缺失或重复')
                seen.add(name)
                history = points(item.get('series') or [], detail_start, detail_end)
                row = model_row(model, name, item, history, 'model-group')
                detail_rows.append(row)
            for row in detail_rows:
                models.append(row)
                name, history = row['group'], row['windows']['24h']['history']
                group = groups.setdefault(name, {'id': 'perf-group:' + name, 'name': name, 'group': name,
                    'modelIds': [], 'status': '未知', 'reportedStatus': '未知', 'heartbeatAt': '', '_points': {},
                    'note': '仅汇总本站目录中已有型号的来源统计；同时间桶取最差已知状态，不计算或冒充全组成功率'})
                ranks = {'未知': 0, '正常': 1, '性能下降': 2, '异常': 3}
                for point in history:
                    previous = group['_points'].get(point['at'])
                    if not previous or ranks[point['status']] > ranks[previous['status']]:
                        group['_points'][point['at']] = {k: point[k] for k in ['at', 'status', 'seconds'] if k in point}
                group['heartbeatAt'] = max(group['heartbeatAt'], row['heartbeatAt'])
        except (httpx.HTTPError, HTTPException, ValueError, KeyError, TypeError) as exc:
            warnings.append(model + '：' + error_text(exc) + '；保留型号汇总，不赋予分组状态')
    if not models or not any(row['successRate'] is not None or row['windows']['24h']['history'] for row in models):
        raise ValueError('当前目录型号未获得性能样本，保留上次记录')
    for group in groups.values():
        values = group.pop('_points')
        history = [values[k] for k in sorted(values)]
        group['windows'] = {'24h': {'history': history}}
        group['status'] = group['reportedStatus'] = history[-1]['status'] if history else '未知'
    if not groups:
        # Preserve model-only data without pretending that it belongs to a channel.
        warnings.append('来源未返回有效型号分组，当前仅有跨分组的型号统计')
    result = snapshot(cfg, list(groups.values()), models)
    result.update(sourceUrl=base + '/pricing', supportedRanges=['24h'], historyCoverage='24h',
                  performanceSummary=metrics(data.get('summary') or {}),
                  sourceWindowStart=epoch(data.get('window_start')), sourceWindowEnd=epoch(data.get('window_end')),
                  summaryModelCount=sum(m in known for m in summaries),
                  summaryScope='来源站点24小时请求统计；排除业务拒绝，并非本站Key实测', historyWarnings=warnings)
    if legacy:
        result.pop('sourceWindowStart', None)
        result.pop('sourceWindowEnd', None)
        result.update(windowBasis='requested-24h', summaryTimeBasis='unreported')
        for row in models:
            if row['scope'] == 'model-summary':
                row['note'] = '来源近期型号汇总，未提供逐点时间；不将无时间戳的近期比率绘成历史。'
            else:
                row['note'] = '来源按24小时参数请求；仅绘制实际返回的小时桶时间，未推算无时间戳的比率。'
    return result
