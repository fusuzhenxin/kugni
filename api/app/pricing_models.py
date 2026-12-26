"""Comparison identities come from the model directory, never source routing names."""
import hashlib
import re
from datetime import date, timedelta
from urllib.parse import urlsplit

from fastapi import HTTPException
from sqlalchemy import select

from .models import Record, now

MODULE = 'pricing-model-aliases'
RECENT_DAYS = 180


def source_date(value):
    """Use documented release dates, never guess a date from a model ID."""
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}(?:-\d{2})?(?:-\d{2})?', value):
        return None
    try:
        parts = [int(v) for v in value.split('-')]
        return date(parts[0], parts[1] if len(parts) > 1 else 1, parts[2] if len(parts) > 2 else 1)
    except ValueError:
        return None


def comparison_eligible(row, today=None):
    if row.status != '已发布':
        return False
    today = today or (now() + timedelta(hours=8)).date()
    data = row.data
    model = data.get('model') or {}
    retired = {'已停用', '已弃用', '已下线', 'retired', 'deprecated', 'discontinued', 'disabled', 'shutdown'}
    if any(str(v or '').strip().lower() in retired for v in [data.get('lifecycle'), model.get('lifecycle'), model.get('status')]):
        return False
    if model.get('deprecated') is True or model.get('isActive') is False:
        return False
    shutdown = source_date(model.get('shutdownDate'))
    if shutdown and shutdown <= today:
        return False
    visibility = data.get('comparisonVisibility')
    if visibility == '隐藏':
        return False
    if visibility == '显示':
        return True
    released = source_date(model.get('releaseDate'))
    return released is not None and 0 <= (today - released).days <= RECENT_DAYS


def extend_catalog(add):
    add(MODULE, '报价型号映射', '/admin/models/pricing-aliases/', [
        dict(key='name', label='映射名称', required=True),
        dict(key='station', label='中转站', type='select', source='stations', required=True),
        dict(key='sourceModelId', label='站方原始型号', required=True,
             help='完整保留站方 API ID；不使用通配符，不自动删除日期、版本、渠道或思考后缀。'),
        dict(key='standardModel', label='标准模型', type='select', source='model-directory', required=True),
        dict(key='evidenceUrl', label='核对依据链接', type='url', required=True),
        dict(key='notes', label='对应关系说明', type='textarea', required=True,
             help='确认同一版本与规格后启用；不同推理模式、日期版本、上下文或规格不要强行合并。'),
        dict(key='status', label='状态', type='select', options=['启用', '停用'], required=True),
    ], [('name', '映射'), ('station', '中转站'), ('sourceModelId', '站方型号'),
        ('standardModel', '标准模型'), ('status', '状态')], group='站点与模型')


def validate_mapping(db, data, row=None):
    station = db.get(Record, data.get('station'))
    target = db.get(Record, data.get('standardModel'))
    if not station or station.module != 'stations' or station.status != '已收录':
        raise HTTPException(422, '请选择已收录的中转站')
    if not target or target.module != 'model-directory' or target.status != '已发布' or not target.data.get('modelId'):
        raise HTTPException(422, '请选择已发布的标准模型')
    source = data.get('sourceModelId')
    if not isinstance(source, str) or not 1 <= len(source.strip()) <= 300 or any(ord(c) < 32 for c in source):
        raise HTTPException(422, '请填写完整的站方型号，最多300字')
    if not isinstance(data.get('notes'), str) or not data['notes'].strip():
        raise HTTPException(422, '请说明型号对应关系的核对依据')
    try:
        link = urlsplit(data.get('evidenceUrl') or '')
        if link.scheme not in ['http', 'https'] or not link.hostname or link.username or link.password:
            raise ValueError()
        link.port
    except (ValueError, TypeError):
        raise HTTPException(422, '请提供有效的公开核对依据链接')
    # Exact, station-scoped identity, also protected against concurrent duplicates.
    slug = hashlib.sha256((station.id + '\0' + source.strip()).encode()).hexdigest()
    if db.scalar(select(Record.id).where(Record.module == MODULE, Record.slug == slug,
                                        Record.id != (row.id if row else ''))):
        raise HTTPException(409, '此站点的这个型号已有映射，请编辑原记录')
    data.update(sourceModelId=source.strip(), slug=slug)


def public_catalog(db):
    records = list(db.scalars(select(Record).where(Record.module == 'model-directory', Record.status == '已发布')
                             .order_by(Record.id)))
    catalog = {}
    targets = {}
    for row in records:
        if not comparison_eligible(row):
            continue
        model_id = str(row.data.get('modelId') or '').strip()
        if not model_id:
            continue
        targets[row.id] = model_id
        catalog.setdefault(model_id, dict(modelId=model_id, name=row.name, vendor=row.data.get('vendor', '')))
    stations = set(db.scalars(select(Record.id).where(Record.module == 'stations', Record.status == '已收录')))
    aliases = []
    for row in db.scalars(select(Record).where(Record.module == MODULE, Record.status == '启用')):
        data = row.data
        if data.get('station') in stations and data.get('standardModel') in targets and data.get('sourceModelId'):
            aliases.append(dict(stationId=data['station'], sourceModelId=data['sourceModelId'],
                                modelId=targets[data['standardModel']], evidenceUrl=data.get('evidenceUrl', '')))
    return dict(modelCatalog=list(catalog.values()), modelAliases=aliases)
