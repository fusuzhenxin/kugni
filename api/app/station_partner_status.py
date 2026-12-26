"""Public provider observations, with exact group identities and real timestamps."""
import re
from datetime import datetime, timedelta, timezone

from bs4 import BeautifulSoup

from .channel_history import observation
from .models import now
from .station_catalog_adapters import array, number, unpack
from .station_source_adapters import expiry

ADAPTERS = ['NFTAI 公开渠道状态', 'BuyToken 公开渠道状态', '真API 公开渠道状态', 'Codecat 公开渠道状态']
STATES = {'ok': '正常', 'healthy': '正常', 'warn': '性能下降', 'degraded': '性能下降',
          'down': '异常', 'maint': '维护中', 'maintenance': '维护中', 'none': '未知', 'unknown': '未知'}


def snapshot(cfg, rows, path, warnings=None):
    return dict(sourceType=cfg['statusAdapter'], sourceUrl=cfg['sourceBaseUrl'] + path,
                channels=rows, modelChannels=[], collectedAt=now().isoformat(), expiresAt=expiry(cfg),
                **({'heartbeatMaxAgeSeconds': 900} if cfg['statusAdapter'] != ADAPTERS[1] else {}),
                historyWarnings=warnings or ([] if rows else ['来源未返回监测项，不能确认渠道状态']))


def status_row(identity, name, platform, data, updated, points, *, ratio=None, availability=None, latency=None, latency_kind='ttft'):
    from .station_sources import plain, stamp
    at = stamp(updated)
    fresh = at is not None and -60 <= (now().replace(tzinfo=timezone.utc) - at).total_seconds() <= 900
    reported = STATES.get(data.get('state'), '未知')
    row = dict(id=identity, name=plain(name, 180), group=plain(name, 180), platform=plain(platform, 180),
               status=reported if fresh else '未核验', reportedStatus=reported,
               heartbeatAt=at.isoformat() if at else '', heartbeatMaxAgeSeconds=900,
               history=sorted({p['at']: p for p in points}.values(), key=lambda p: p['at']),
               note='站方公开监测；首字时间、时间桶可用率与请求成功率分别保留，非本站 Key 实测')
    if ratio is not None: row['groupRatio'] = ratio
    if latency is not None:
        row.update(latencyMs=latency, latencyKind=latency_kind)
        if latency_kind == 'ttft': row['ttftMs'] = latency
    if availability is not None and 0 <= availability <= 1: row['uptime24h'] = round(availability * 100, 3)
    return row


def public_json_channels(client, cfg):
    base, adapter = cfg['sourceBaseUrl'], cfg['statusAdapter']
    if adapter == ADAPTERS[3]:
        data = unpack(client.get(base + '/api/v1/status'))
        rows, seen = [], set()
        for group in array(data.get('groups'), 500):
            identity = str(group.get('id') or '')
            if not identity or identity in seen: raise ValueError('Codecat 状态标识缺失或重复')
            seen.add(identity)
            points = [p for b in array(group.get('buckets') or [], 500)
                      if (p := observation(b.get('start_at'), STATES.get(b.get('state'), '未知'),
                                           latencyMs=number(b.get('latency_ms')), seconds=1800))]
            row = status_row('codecat:' + identity, group.get('name') or identity, group.get('provider') or '', group,
                             group.get('observed_at'), points, availability=number(group.get('availability_rate')),
                             latency=number(group.get('latency_ms')), latency_kind='reported')
            success = number(group.get('success_rate'))
            if success is not None and success <= 1: row['successRate'] = round(success * 100, 3)
            rows.append(row)
        return snapshot(cfg, rows, '/status')
    nft = adapter == ADAPTERS[0]
    data = client.get(base + '/status-data.json') if nft else unpack(client.get(base + '/api/v1/zhen/status'))
    catalog = client.get(base + '/pricing-data.json') if nft else unpack(client.get(base + '/api/v1/model-plaza'))
    raw_groups = data.get('groups')
    if nft:
        if not isinstance(raw_groups, dict) or len(raw_groups) > 500: raise ValueError('NFTAI 状态分组结构无效')
        groups = [dict(g, platform=v.get('key', '')) for v in array(catalog.get('vendors'), 100)
                  for g in array(v.get('groups'), 300)]
        lookup = raw_groups
    else:
        groups = array(catalog.get('groups'), 300)
        status_groups = array(raw_groups, 500)
        lookup = {str(g.get('id')): g for g in status_groups}
        if len(lookup) != len(status_groups): raise ValueError('真API 状态分组重复')
    rows, seen = [], set()
    for group in groups:
        identity = str(group.get('source_id') if nft else group.get('id'))
        if identity in seen: raise ValueError('状态目录分组重复')
        seen.add(identity)
        value = lookup.get(identity)
        if value is None: continue  # Published catalog without an observation is not a healthy channel.
        points = [p for b in array(value.get('buckets') or [], 500)
                  if (p := observation(b.get('start') if nft else b.get('t'), STATES.get(b.get('s'), '未知'),
                                       latencyMs=number(b.get('t') if nft else b.get('ttft_ms')),
                                       seconds=number(data.get('bucket_seconds') if nft else data.get('bucket_s'))))]
        rows.append(status_row(('nftai:' if nft else 'zhen:') + identity, group.get('name') or identity,
                               group.get('platform') or '', value, data.get('updated'), points,
                               ratio=number(group.get('rate') if nft else group.get('rate_multiplier')),
                               availability=number(value.get('uptime24')), latency=number(value.get('ttft_ms'))))
    return snapshot(cfg, rows, '/status.html' if nft else '/status')


def short_date(value):
    """Public BuyToken labels omit year; resolve the nearest past date in UTC+8."""
    zone = timezone(timedelta(hours=8))
    current = now().replace(tzinfo=timezone.utc).astimezone(zone)
    match = re.match(r'(\d{2}/\d{2} \d{2}:\d{2})', value)
    if not match: raise ValueError('BuyToken 状态时间标签缺失')
    candidates = []
    for year in [current.year - 1, current.year, current.year + 1]:
        try: at = datetime.strptime(f'{year}/{match[1]}', '%Y/%m/%d %H:%M').replace(tzinfo=zone)
        except ValueError: continue
        if current - timedelta(days=30) <= at <= current + timedelta(minutes=1): candidates.append(at)
    if len(candidates) != 1: raise ValueError('BuyToken 状态时间标签无法确定年份')
    return candidates[0]


def buytoken_channels(html, cfg):
    soup = BeautifulSoup(html, 'html.parser')
    blocks = soup.select('.gs-fine .gs-f')
    if not 1 <= len(blocks) <= 500: raise ValueError('BuyToken 状态列表缺失')
    rows, seen = [], set()
    mapping = {'gs-ok': '正常', 'gs-warn': '性能下降', 'gs-deep': '性能下降', 'gs-bad': '异常', 'gs-na': '未知'}
    for block in blocks:
        name = block.select_one('.gs-gname')
        if not name: raise ValueError('BuyToken 状态分组名称缺失')
        name = name.get_text(strip=True)
        if name in seen: raise ValueError('BuyToken 状态分组重复')
        seen.add(name)
        points = []
        for bar in block.select('.gs-strip > .gs-sq'):
            label = bar.select_one('.gs-tt')
            if not label: raise ValueError('BuyToken 状态样本缺少时间')
            at = short_date(label.get_text(' ', strip=True))
            state = next((v for k, v in mapping.items() if k in bar.get('class', [])), '未知')
            point = observation(at.isoformat(), state, seconds=1200)
            if point: points.append(point)
        # HH:mm update label has no calendar date. Do not invent a live heartbeat.
        row = status_row('buytoken:' + name, name, '', {'state': 'unknown'}, None, points)
        row['reportedStatus'] = points[-1]['status'] if points else '未知'
        row['note'] = '站方近6小时真实时间桶；页面省略年份，按北京时间最近30天解析；未提供完整更新日期，当前状态标为未核验'
        header = block.select_one('.gs-f1 > b')
        if header:
            match = re.fullmatch(r'(\d+(?:\.\d+)?)%', header.get_text(strip=True))
            if match and 0 <= float(match[1]) <= 100:
                row['sourceWindowAvailability'] = float(match[1])
                row['sourceWindow'] = '6h'
        rows.append(row)
    return snapshot(cfg, rows, '/console/status', ['BuyToken 仅展示时分更新时间；保留真实时间桶，不伪造实时心跳'])


def channels(client, cfg):
    if cfg['statusAdapter'] == ADAPTERS[1]:
        return buytoken_channels(client.text(cfg['sourceBaseUrl'] + '/console/status'), cfg)
    return public_json_channels(client, cfg)
