"""One scheduling policy for live delivery, previews, packages and administration."""
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

from fastapi import HTTPException
from sqlalchemy import select

from .models import Record, now

BEIJING = timezone(timedelta(hours=8))
POSITIONS = {
    'home_sponsor': ('首页宣传横幅', 1),
    'rank_top': ('榜首广告位', 1), 'sponsor': ('全站角标', 2),
    'list_header': ('列表标题旁', 1),
    'list_top': ('列表顶部', 4), 'footer': ('全站页脚', None),
}
PACKAGES = {'list_footer': ('list_top', 'footer'), 'full': ('sponsor', 'list_top', 'footer')}
LABELS = {**{k: v[0] for k, v in POSITIONS.items()}, 'list_footer': '列表顶部＋全站页脚', 'full': '全站角标＋列表顶部＋全站页脚'}
LEGACY = {'首页横幅': 'list_top', 'home-banner': 'list_top', '站点列表': 'list_top', 'station-inline': 'list_top', '站点详情页': 'footer', 'station-detail': 'footer', '模型资料页': 'list_top', 'model-banner': 'list_top'}
RESERVED = {'已通过', '投放中'}


def clock():
    return now().replace(tzinfo=timezone.utc).astimezone(BEIJING)


def placement_code(db, value):
    if value in LABELS: return value
    if value in LABELS.values(): return next(k for k, label in LABELS.items() if label == value)
    row = db.get(Record, value) if value else None
    raw = row.data.get('code') or row.slug or row.name if row and row.module == 'placements' else value
    return LEGACY.get(raw, raw)


def positions(db, value):
    code = placement_code(db, value)
    return PACKAGES.get(code, (code,) if code in POSITIONS else ())


def date_value(value, field):
    try:
        # Date-only schedules are deliberately midnight Beijing, end exclusive.
        if not isinstance(value, str) or len(value) != 10: raise ValueError()
        return datetime.strptime(value, '%Y-%m-%d').replace(tzinfo=BEIJING)
    except (ValueError, TypeError):
        raise HTTPException(422, field + '必须是有效日期 YYYY-MM-DD')


def interval(data):
    start, end = date_value(data.get('start'), '开始日期'), date_value(data.get('end'), '到期日期')
    if end <= start: raise HTTPException(422, '到期日期须晚于开始日期，且不包含到期当天')
    return start, end


def paused(row):
    return row.status == '已暂停' or row.data.get('paused') is True


def active(row, at=None):
    if row.module != 'campaigns' or row.status != '投放中' or paused(row): return False
    try:
        start, end = interval(row.data)
        return start <= (at or clock()) < end
    except HTTPException:
        return False


def state(row, at=None):
    if paused(row): return '已暂停'
    if row.status != '投放中': return row.status
    try:
        start, end = interval(row.data)
        at = at or clock()
        if at >= end: return '已到期'
        if at < start: return '待开始'
        if end <= at + timedelta(days=7): return '即将到期'
        return '在投'
    except HTTPException:
        return '档期待补全'


def host(value):
    try: return (urlsplit(value).hostname or '').lower().removeprefix('www.')
    except ValueError: return ''


def station_for(db, target):
    domain = host(target)
    return next((r for r in db.scalars(select(Record).where(Record.module == 'stations', Record.status == '已收录')) if domain and domain in [host(r.data.get('domain', '')), host(r.data.get('registerUrl', ''))]), None)


def validate(db, data, exclude=None, reserve=True):
    result = dict(data)
    if not isinstance(result.get('paused', False), bool): raise HTTPException(422, '暂停状态必须是布尔值')
    for key, limit in [('name', 100), ('description', 100), ('body', 500)]:
        value = str(result.get(key) or '').strip()
        if len(value) > limit: raise HTTPException(422, f'{key}不能超过 {limit} 字')
        result[key] = value
    if not result['name']: raise HTTPException(422, '请填写广告名称')
    target = str(result.get('target') or '')
    try:
        parts = urlsplit(target)
        if parts.scheme not in ['http', 'https'] or not parts.hostname or parts.username or parts.password or any(ord(c) < 32 for c in target): raise ValueError()
    except ValueError: raise HTTPException(422, '跳转地址需要有效的 HTTP/HTTPS 地址')
    creative = str(result.get('creative') or '')
    try:
        if creative and not (creative.startswith('/uploads/') or (urlsplit(creative).scheme in ['http', 'https'] and host(creative))): raise ValueError()
    except ValueError: raise HTTPException(422, '图片地址须为上传图片或 HTTP/HTTPS 地址')
    result['placement'] = placement_code(db, result.get('placement', ''))
    if result['placement'] not in LABELS: raise HTTPException(422, '请选择有效的广告位或组合套餐')
    start, end = interval(result)
    if result['placement'] == 'rank_top':
        station = station_for(db, target)
        if not station: raise HTTPException(422, '榜首广告目标域名必须对应已启用的收录站点')
        result['stationId'] = station.id
    else: result.pop('stationId', None)
    if reserve and not result.get('paused'):
        check_capacity(db, result, exclude)
    return result


def check_capacity(db, data, exclude=None):
    # Lock stable slot rows, including empty slots. All writers take locks in the
    # same order, preventing concurrent package bookings from over-selling PG.
    list(db.scalars(select(Record).where(Record.module == 'placements').order_by(Record.id).with_for_update()))
    start, end = interval(data)
    rows = list(db.scalars(select(Record).where(Record.module == 'campaigns', Record.status.in_(RESERVED))))
    for position in positions(db, data.get('placement')):
        capacity = POSITIONS[position][1]
        if capacity is None: continue
        events = [(start, 1), (end, -1)]
        for row in rows:
            if row.id == exclude or paused(row) or position not in positions(db, row.data.get('placement')): continue
            try: a, b = interval(row.data)
            except HTTPException: continue
            if a < end and b > start:
                events += [(max(a, start), 1), (min(b, end), -1)]
        count = 0
        for day, change in sorted(events, key=lambda x: (x[0], x[1])):
            count += change
            if count > capacity:
                raise HTTPException(409, f'{LABELS[position]}在 {day:%Y-%m-%d} 档期已满（最多 {capacity} 条），请调整位置或日期')


def public_item(row):
    return dict(id=row.id, name=row.name, **{k: row.data.get(k, '') for k in ['description', 'body', 'creative', 'target', 'start', 'end', 'stationId', 'placement']})


def public_config(db):
    result = dict(homeSponsor=[], rankTop=[], sponsor=[], listHeader=[], listTop=[], footer=[])
    at, changes = clock(), []
    names = dict(home_sponsor='homeSponsor', rank_top='rankTop', sponsor='sponsor', list_header='listHeader', list_top='listTop', footer='footer')
    rows = db.scalars(select(Record).where(Record.module == 'campaigns', Record.status == '投放中').order_by(Record.created_at, Record.id))
    for row in rows:
        if not paused(row):
            try:
                changes += [t for t in interval(row.data) if t > at]
            except HTTPException: pass
        if active(row, at):
            if placement_code(db, row.data.get('placement')) == 'rank_top' and not station_for(db, row.data.get('target', '')): continue
            for position in positions(db, row.data.get('placement')):
                target = result[names[position]]
                cap = POSITIONS[position][1]
                if cap is None or len(target) < cap: target.append(public_item(row))
    result['nextChangeAt'] = min(changes).isoformat() if changes else None
    return result


def ensure_placements(db):
    for code, label in LABELS.items():
        rid = 'ad-placement-' + code
        row = db.get(Record, rid)
        size = '1050 × 420' if code == 'home_sponsor' else ('920 × 300' if code == 'list_header' else '920 × 350')
        if not row:
            description = (
                '首页标题旁的整幅宣传图，手机端移至标题下方，每个档期限 1 条。'
                if code == 'home_sponsor'
                else '站点列表标题右侧的横向广告位，建议使用 920 × 300 像素图片，每个档期限 1 条。'
                if code == 'list_header'
                else '组合套餐分别占用每个包含位置的名额；北京时间，到期日不包含。'
            )
            db.add(Record(id=rid, module='placements', slug=code, name=label, status='可投放', data=dict(name=label, code=code, capacity=POSITIONS.get(code, ('', None))[1], size=size, price=0, pricingMode='按周', description=description)))
        else:
            data = dict(row.data)
            if not data.get('name'):
                data['name'] = row.name
            if code == 'home_sponsor':
                data['size'] = size
            if data != row.data:
                row.data = data
