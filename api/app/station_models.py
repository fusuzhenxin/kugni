"""Exact-model catalogs: ecosystem tags and pricing groups are not model counts."""
import math
import re
from sqlalchemy import select
from .models import Record


def model_ids(data):
    values = data.get('modelIds')
    if not isinstance(values, list):
        values = [row['cells'][0] for row in data.get('rows', []) if isinstance(row, dict) and isinstance(row.get('cells'), list) and row['cells']]
    return list(dict.fromkeys(value.strip() for value in values if isinstance(value, str) and value.strip()))


def catalog_meta(source):
    ids = model_ids(source.data) if source else []
    return dict(modelCount=len(ids) if ids else None, sourceModelCount=len(ids) if ids else None,
                modelCatalogUpdatedAt=(source.data.get('collectedAt') or source.data.get('dataAsOf') or '') if source else '',
                modelCatalogSource=source.data.get('sourceUrl', '') if source else '')


def annotate(db, stations):
    slugs = [s['slug'] for s in stations]
    sources = {r.slug: r for r in db.scalars(select(Record).where(Record.module == 'source-pricing', Record.status == '已发布', Record.slug.in_(slugs)))} if slugs else {}
    return [{**station, **catalog_meta(sources.get(station['slug']))} for station in stations]


def model_identity(value):
    return re.sub(r'[._]', '-', value.strip().casefold())


def catalog_matches(db, stations, configured_ids):
    """Project only configured model matches, without sending full price catalogs."""
    slugs = [station['slug'] for station in stations]
    configured = {model_identity(value): value for value in configured_ids if value.strip()}
    if not slugs or not configured:
        return {}
    sources = db.scalars(select(Record).where(
        Record.module == 'source-pricing',
        Record.status == '已发布',
        Record.slug.in_(slugs),
    ))
    return {
        source.slug: sorted({configured[key] for value in model_ids(source.data)
                             if (key := model_identity(value)) in configured})
        for source in sources
    }


def minimum_rate(data):
    try: index = data.get('headers', []).index('倍率')
    except ValueError: return None
    values = []
    for row in data.get('rows', []):
        cells = row.get('cells', [])
        match = re.fullmatch(r'(\d+(?:\.\d+)?)\s*[x×]', str(cells[index]).strip(), re.I) if len(cells) > index else None
        if match and math.isfinite(value := float(match[1])): values.append(value)
    return min(values) if values else None


def pricing_summary(source):
    return {**{key: source.data.get(key) for key in ['dataAsOf', 'collectedAt', 'sourceUrl', 'currency', 'unitVerified']},
            'id': source.id, 'name': source.name, 'status': source.status,
            'station': source.slug, **catalog_meta(source), 'minimumRate': minimum_rate(source.data), 'headers': [], 'rows': []}
