"""Small, current discovery projections; no credentials, drafts or test evidence."""
import re
from datetime import timezone

from fastapi import HTTPException
from sqlalchemy import select

from .config import settings
from .localization import builtins, public_bundle
from .models import Record
from .station_models import catalog_meta

PUBLIC = ['已收录', '已发布', '启用']


def rows(db, module):
    statuses = {'stations': ['已收录'], 'model-directory': ['已发布'], 'model-packages': ['已发布'],
                'source-pricing': ['已发布'], 'articles': ['已发布']}.get(module, PUBLIC)
    return list(db.scalars(select(Record).where(Record.module == module, Record.status.in_(statuses)).order_by(Record.created_at)))


def stamp(value):
    return value.replace(tzinfo=timezone.utc).isoformat() if value.tzinfo is None else value.isoformat()


def group(path):
    if path.startswith('/stations/'): return 'stations'
    if path == '/models/' or path.startswith('/models/'): return 'models'
    if path == '/coding-plans/' or path.startswith('/coding-plans/'): return 'plans'
    if path.startswith(('/articles/', '/free-resources')): return 'content'
    return 'pages'


def model_english_ready(row, dictionary):
    model = row.data.get('model', {})
    labels = [row.name, model.get('displayName', ''), model.get('license', ''),
              (model.get('organization') or {}).get('nameEn', ''), (model.get('bestRelay') or {}).get('siteName', '')]
    for quote in [model.get('officialPricing') or {}, model.get('bestRelay') or {}]:
        unit = quote.get('unitLabel') or quote.get('unit') or ''
        labels.append((unit.get('en') or unit.get('zh') or '') if isinstance(unit, dict) else unit)
    description = (model.get('description') or {}).get('en') or (model.get('subtitle') or {}).get('en') or dictionary.get((model.get('description') or {}).get('zh') or row.data.get('summary', ''), '')
    return bool(description) and all(not re.search(r'[\u3400-\u9fff]', dictionary.get(str(label or ''), str(label or ''))) for label in labels + [description])


def sitemap_rows(db, routes):
    dictionary = {**builtins(), **public_bundle(db)['dictionary']}
    output = {}
    seo = {r.data.get('path'): r for r in rows(db, 'seo')}
    def add(path, updated=None, module='', record=None):
        path = '/' if path == '/' else '/' + path.strip('/') + '/'
        if path == '/benefits/' or re.match(r'^/(?:en/)?(?:admin|publisher|auth|account|compare)(?:/|$)', path): return
        if re.match(r'^/tools/(?:history|.*reports?|api-check/executions)(?:/|$)', path): return
        policy = seo.get(path.rstrip('/') or '/') or seo.get(path)
        # Catalog/detail pages use their own metadata; ordinary pages and
        # categories honor the same editorial index switch as getPublicSEO.
        if module not in ['stations', 'models', 'model-directory', 'model-packages'] and policy and policy.data.get('index') == '否': return
        output[path] = {'path': path, 'updated': updated, 'group': group(path), 'allowIndex': True,
                        'direct': module == 'model-directory',
                        'englishReady': model_english_ready(record, dictionary) if module == 'model-directory' else False}
    for route in routes:
        if not route.get('index'): continue
        if route['id'].startswith(('station-', 'model-', 'category-')) and route['path'].startswith(('/stations/', '/models/')): continue
        add(route['path'])
    for module, prefix in [('stations', '/stations/'), ('categories', '/stations/categories/'), ('models', '/models/'),
                           ('articles', '/articles/'), ('model-directory', '/models/'), ('model-packages', '/coding-plans/')]:
        for row in rows(db, module):
            if row.slug: add(prefix + row.slug, stamp(row.updated_at), module, row)
    return {'items': list(output.values())}


def discovery_data(db, kind):
    if kind not in ['stations', 'models', 'pricing']: raise HTTPException(404, '公开资料不存在')
    root = settings().site_url.rstrip('/')
    stations = rows(db, 'stations')
    visible = {r.slug for r in stations}
    quotes = {r.slug: r for r in rows(db, 'source-pricing') if r.slug in visible}
    updated = list(stations)
    items = []
    if kind == 'stations':
        for row in stations:
            data = row.data
            items.append({'slug': row.slug, 'name': row.name, 'url': root + '/stations/' + row.slug + '/',
                          'domain': data.get('domain', ''), 'homepage': data.get('domain', ''),
                          'summary': data.get('summary', ''), 'description': data.get('description') or data.get('summary', ''),
                          'modelEcosystems': data.get('models', []), **catalog_meta(quotes.get(row.slug)),
                          'payments': data.get('payments', []), 'category': data.get('kind', ''), 'categories': data.get('categories', []),
                          'benefit': data.get('listBenefit', ''), 'minRecharge': data.get('minRecharge', ''),
                          'invoice': data.get('invoice', '未确认'), 'refund': data.get('refund', '未确认'),
                          'serviceStatus': data.get('serviceStatus', '待核验'), 'serviceNote': data.get('serviceNote', ''),
                          'sourceUrl': data.get('source') or data.get('domain', ''), 'sourceDate': data.get('sourceDate', ''),
                          'sourceAvailabilityPercent': data.get('sourceUptime'), 'sourceLatencyMs': data.get('sourceLatency'),
                          'updatedAt': stamp(row.updated_at), 'kugniScore': None,
                          'testEvidenceUrl': root + '/stations/' + row.slug + '/#tests-heading'})
        updated += list(quotes.values())
    elif kind == 'models':
        ecosystem_rows = rows(db, 'models')
        aliases = {'openai': 'GPT', 'claude': 'Claude', 'gemini': 'Gemini', 'deepseek': 'DeepSeek',
                   'grok': 'Grok', 'glm': 'GLM', 'qwen': 'Qwen', 'kimi': 'Kimi'}
        items = [{'slug': r.slug, 'name': r.name, 'type': 'model-ecosystem', 'url': root + '/models/' + r.slug + '/',
                  'stationSlugs': [s.slug for s in stations if aliases.get(r.slug, r.name) in s.data.get('models', [])]} for r in ecosystem_rows]
        models = rows(db, 'model-directory')
        catalog = []
        for row in models:
            model = row.data.get('model', {})
            catalog.append({'slug': row.slug, 'name': row.name, 'modelId': row.data.get('modelId') or model.get('modelId'),
                            'url': root + '/models/' + row.slug + '/', 'summary': row.data.get('summary', ''),
                            'contextTokens': model.get('contextTokens'), 'maxOutputTokens': model.get('maxOutputTokens'),
                            'publisher': (model.get('organization') or {}).get('nameEn', ''),
                            'sourceDate': row.data.get('collectedAt', ''), 'updatedAt': stamp(row.updated_at)})
        updated += ecosystem_rows + models
    else:
        for slug, row in quotes.items():
            data = row.data
            items.append({'station': slug, 'url': root + '/stations/' + slug + '/', 'headers': data.get('headers', []),
                          'rows': [{'cells': r.get('cells', [])} for r in data.get('rows', []) if isinstance(r, dict)],
                          'sourceUrl': data.get('sourceUrl', ''), 'dataAsOf': data.get('collectedAt') or data.get('dataAsOf', ''),
                          'currency': data.get('currency'), 'unitVerified': data.get('unitVerified') is True,
                          'note': '保留来源分组、币种与单位；倍率不等于每百万 Token 单价。'})
        updated += list(quotes.values())
    result = {'schemaVersion': '1.1', 'dataAsOf': max((stamp(r.updated_at) for r in updated), default=None),
              'isLiveMonitoring': False, 'source': root, 'licenseNote': '公开资料；引用请保留每条来源、资料日期和本站详情链接。',
              'items': items, 'total': len(items)}
    if kind == 'models': result.update(catalog=catalog, catalogTotal=len(catalog))
    return result
