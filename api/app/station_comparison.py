"""Evidence for exact-model comparisons; never infer scores or monetary units."""
from collections import Counter
from urllib.parse import urlsplit

from fastapi import HTTPException
from sqlalchemy import func, select

from .models import Record, Report, now
from .station_sources import public_snapshot
from .station_pricing import numeric

KINDS = ['中转站检测', '基础可用性', '延迟与成功率', '流式性能', '糖果测试', '模型指纹']


def station_for_endpoint(db, base_url):
    """Only link a known public base, not a similar name or unrelated subdomain."""
    def identity(url):
        try:
            value = urlsplit(url)
            path = value.path.rstrip('/')
            if path in ['/v1', '/v1beta']: path = ''
            return value.scheme, value.hostname, value.port, path
        except ValueError:
            return None
    target = identity(base_url)
    matches = [s.id for s in db.scalars(select(Record).where(Record.module == 'stations', Record.status == '已收录'))
               if target and target == identity(s.data.get('domain', ''))]
    return matches[0] if len(matches) == 1 else None


def report_summary(report):
    """Explicit public allowlist. No answers, credentials, owner or share tokens."""
    e = report.evidence or {}
    result = dict(id=report.id, type=report.test_type, model=report.model, score=report.score,
                  date=report.created_at.isoformat(), protocol=e.get('protocol'), version=e.get('version'),
                  complete=e.get('complete'), group=e.get('group'), verdict=e.get('verdict'),
                  href='/tools/api-check/reports/' + report.id + '/')
    result['metrics'] = {k: e.get(k) for k in ['successRate', 'successCount', 'requestCount', 'total',
        'averageLatencyMs', 'ttftMs', 'tokensPerSecond', 'correct', 'answered', 'counted']}
    result['checks'] = [{k: c.get(k) for k in ['id', 'label', 'status']} for c in e.get('checks', [])[:30]]
    if report.test_type == '模型指纹':
        fingerprint = e.get('fingerprint') or {}
        result['fingerprint'] = {k: fingerprint.get(k) for k in ['state', 'predictionName', 'prediction', 'probability', 'usedOutputs', 'bank']}
    return result


def comparison(db, station_ids, requested_model=''):
    ids = list(dict.fromkeys(station_ids))
    if not 1 <= len(ids) <= 4 or any(not value or len(value) > 100 for value in ids):
        raise HTTPException(422, '请选择 1–4 家服务商')
    stations = list(db.scalars(select(Record).where(Record.module == 'stations', Record.status == '已收录', Record.id.in_(ids))))
    if len(stations) != len(ids): raise HTTPException(404, '对比站点不存在或已下架')
    stations.sort(key=lambda s: ids.index(s.id))
    sources = {s.slug: s for s in db.scalars(select(Record).where(Record.module == 'source-pricing', Record.status == '已发布', Record.slug.in_([s.slug for s in stations])))}
    manual = list(db.scalars(select(Record).where(Record.module == 'pricing', Record.status.in_(['启用', '已发布']))))
    def belongs(quote, station):
        return quote.data.get('stationId') == station.id or quote.data.get('station') in [station.id, station.slug, station.name]
    available = {}
    def add(model, station_id):
        if isinstance(model, str) and model and len(model) <= 180:
            available.setdefault(model, set()).add(station_id)
    snapshots = {}
    for s in stations:
        for q in manual:
            if belongs(q, s): add(q.data.get('modelId'), s.id)
        source = sources.get(s.slug)
        for row in (source.data.get('rows', []) if source else []):
            add((row.get('cells') or [None])[0], s.id)
        for model in s.data.get('sourceModelIds', []): add(model, s.id)
        snapshot = snapshots[s.id] = public_snapshot(s)
        for ch in (snapshot or {}).get('channels', []) + (snapshot or {}).get('modelChannels', []):
            for model in ch.get('modelIds', []): add(model, s.id)
    public_reports = (Report.station_id.in_(ids), Report.status == '已通过', Report.visibility == '公开可见')
    for model, station_id in db.execute(select(Report.model, Report.station_id).where(*public_reports).distinct()):
        add(model, station_id)
    models = sorted(available, key=lambda m: (-len(available[m]), m.lower()))
    model = requested_model or next(iter(models), '')
    # Latest per station and test kind, without an arbitrary global history limit.
    ranked = select(Report.id, func.row_number().over(partition_by=[Report.station_id, Report.test_type],
                    order_by=[Report.created_at.desc(), Report.id.desc()]).label('position')).where(*public_reports, Report.model == model).subquery()
    reports = list(db.scalars(select(Report).join(ranked, Report.id == ranked.c.id).where(ranked.c.position == 1)))
    items = []
    for s in stations:
        source = sources.get(s.slug)
        pricing = source.data if source else {}
        quotes = []
        for row in pricing.get('rows', []):
            cells = row.get('cells', [])
            if not cells or cells[0] != model: continue
            p = row.get('pricing') or {}
            quotes.append({'group': cells[1] if len(cells) > 1 else '', 'cells': cells[:5],
                           'pricing': {k: p.get(k) for k in ['currency', 'unit', 'input', 'output', 'cache',
                               'pricePerCall', 'unitVerified', 'billingMode', 'billingExpression', 'groupRatio', 'endpoints']}})
        for q in manual:
            p = q.data
            if not belongs(q, s) or p.get('modelId') != model: continue
            unit = p.get('unit')
            factor = 1000 if unit == '千 Token' else 1
            normalized = {k: numeric(p.get(k)) * factor if numeric(p.get(k)) is not None else None for k in ['input', 'output', 'cache']}
            verified = p.get('currency') in ['CNY', 'USD'] and unit in ['千 Token', '百万 Token']
            group = p.get('group') or '分组未记录 · ' + q.name
            quotes.append({'group': group, 'updatedAt': q.updated_at.isoformat(),
                'cells': [model, group, '—', '后台维护报价', '—'],
                'pricing': {**normalized, 'currency': p.get('currency'), 'unit': '百万 Token' if verified else unit,
                            'unitVerified': verified}})
        snapshot = snapshots[s.id]
        all_channels = ((snapshot or {}).get('channels', []) + (snapshot or {}).get('modelChannels', []))
        overview = (snapshot or {}).get('channels') or (snapshot or {}).get('modelChannels') or []
        channels, seen = [], set()
        for ch in all_channels:
            identity = ch.get('id') or (ch.get('name'), ch.get('group'))
            if model not in ch.get('modelIds', []) or identity in seen: continue
            seen.add(identity)
            channels.append(ch)
        items.append({'id': s.id, 'modelListed': s.id in available.get(model, set()),
            'quotes': quotes, 'pricingUpdatedAt': pricing.get('collectedAt') or pricing.get('dataAsOf'),
            'pricingSourceUrl': pricing.get('sourceUrl'),
            'reports': {r.test_type: report_summary(r) for r in reports if r.station_id == s.id and r.test_type in KINDS},
            'channelSnapshot': {k: snapshot.get(k) for k in ['collectedAt', 'sourceUrl', 'sourceType', 'stale', 'historyKind', 'historyScope', 'supportedRanges']} if snapshot else None,
            'channels': channels, 'channelCount': len(overview),
            'channelStates': dict(Counter(ch.get('status', '未核验') for ch in overview))})
    return {'model': model, 'models': [{'id': m, 'providers': len(available[m])} for m in models],
            'items': items, 'generatedAt': now().isoformat()}
