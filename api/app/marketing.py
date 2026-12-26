"""Safe public presentation data and validation for announcement/reward editors."""
import hashlib
import json
import math
import re
from datetime import datetime
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from fastapi import HTTPException


def today():
    return datetime.now(ZoneInfo('Asia/Shanghai')).date().isoformat()


def destination(value):
    if not value: return ''
    if not isinstance(value, str) or len(value) > 1000 or any(ord(c) < 33 for c in value) or '\\' in value:
        raise HTTPException(422, '链接格式不正确')
    if value.startswith('/') and not value.startswith('//'): return value
    try:
        parsed = urlsplit(value)
        if parsed.scheme in ['http', 'https'] and parsed.hostname and not parsed.username and not parsed.password:
            return value
    except ValueError:
        pass
    raise HTTPException(422, '链接需为站内路径或 HTTP/HTTPS 地址')


def validate(data, kind):
    for field in (['icon'] if kind == 'announcement' else ['icon', 'image']):
        value = data.get(field)
        if value and (not isinstance(value, str) or not re.fullmatch(r'/uploads/[a-f0-9]{32}\.webp', value)):
            raise HTTPException(422, '请使用上传的图片素材')
    for field in ['start', 'end', 'date', 'codeExpires']:
        value = data.get(field)
        if value:
            try: datetime.strptime(value, '%Y-%m-%d')
            except (ValueError, TypeError): raise HTTPException(422, '日期格式不正确')
    if kind == 'announcement':
        data['buttonUrl'] = destination(data.get('buttonUrl', ''))
        if data.get('status') == '启用' and (not str(data.get('body', '')).strip() or not str(data.get('name', '')).strip()):
            raise HTTPException(422, '启用公告前请填写标题和正文')
        for field, default, low, high in [('delaySeconds', 0, 0, 300), ('repeatHours', 24, .05, 8760)]:
            try: value = float(data.get(field) if data.get(field) not in [None, ''] else default)
            except (TypeError, ValueError): raise HTTPException(422, '弹窗时间需要有效数字')
            if not math.isfinite(value) or not low <= value <= high: raise HTTPException(422, '弹窗时间超出有效范围')
            data[field] = value
        if bool(data.get('buttonText')) != bool(data.get('buttonUrl')):
            raise HTTPException(422, '按钮文字与按钮链接需要同时填写，或同时留空')
    else:
        data['redemptionUrl'] = destination(data.get('redemptionUrl', ''))
        for field, default, low, high in [('cost', 1, 1, 100000000), ('stock', 0, 0, 100000000), ('dailyLimit', 1, 1, 100000), ('perUserLimit', 0, 0, 100000), ('codesPerRedemption', 1, 1, 20)]:
            try: value = float(default if data.get(field) in [None, ''] else data[field])
            except (TypeError, ValueError): raise HTTPException(422, '积分、库存和限兑次数需要有效整数')
            if not math.isfinite(value) or not value.is_integer() or not low <= value <= high:
                raise HTTPException(422, '积分、库存、限兑次数或兑换码数量超出有效范围')
            data[field] = int(value)
        if data.get('deliveryMode') == '自动发码': data['stockMode'] = '限量'
        slug = data.get('slug')
        if slug and not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', slug): raise HTTPException(422, '奖品编号只支持小写英文、数字和连字符')


def announcement(db):
    from .models import Record
    row = db.get(Record, 'site-announcement-main')
    if not row or row.status != '启用': return None
    data = row.data
    if data.get('start') and data['start'] > today() or data.get('end') and data['end'] < today(): return None
    public = {k: data.get(k, '') for k in ['body', 'date', 'icon', 'theme', 'buttonText', 'buttonUrl', 'scope']}
    public['name'] = row.name
    public['version'] = hashlib.sha256(json.dumps(public, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:20]
    return {**public, 'delaySeconds': data.get('delaySeconds', 0), 'repeatMode': data.get('repeatMode', '同一版本仅一次'), 'repeatHours': data.get('repeatHours', 24)}


def reward_public(db, row):
    from .reward_delivery import available_stock
    fields = ['brand', 'badge', 'description', 'icon', 'image', 'cost', 'stockMode', 'dailyLimit', 'perUserLimit', 'deliveryMode', 'codesPerRedemption', 'end', 'deadlineNote']
    stock = available_stock(db, row) if row.data.get('deliveryMode') == '自动发码' else int(row.data.get('stock') or 0)
    unlimited = row.data.get('stockMode') == '不限量' and row.data.get('deliveryMode') != '自动发码'
    expired = bool(row.data.get('end') and row.data['end'] < today())
    return {**{k: row.data.get(k) for k in fields}, 'id': row.id, 'name': row.name, 'status': row.status, 'stock': stock, 'available': row.status == '启用' and not expired and (unlimited or stock > 0), 'expired': expired}
