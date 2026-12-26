import json
import re
import secrets
from fastapi import APIRouter, Depends, HTTPException, Query, Response, Request
from fastapi.responses import HTMLResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from .catalog import SHARED
from .db import get_db
from .models import PageRedirect, Record, Report, now
from .serialization import record_json


def public_json(record):
    data = {k: v for k, v in record_json(record).items() if k not in ['note', 'ownerId', 'reviewNote', 'publishedStationId'] and not k.startswith('_')}
    if record.module == 'stations':
        data.pop('sourceModelIds', None)
        data['modelCount'] = None  # Annotated from exact IDs, never ecosystem tags.
        snapshot = next((s for s in seed['source']['sites'] if s['id'] == record.id), {})
        data['sourceModelCount'] = None
        data['sourceUrl'] = snapshot.get('sourceUrl') or data.get('source', '')
        # Newly published stations can legitimately have no model or policy data.
        for key in ['models', 'payments', 'tags', 'categories']:
            if not isinstance(data.get(key), list):
                data[key] = [data['category']] if key == 'categories' and data.get('category') else []
            data[key] = [value for value in data[key] if value]
        for key in ['domain', 'summary', 'category']:
            data[key] = data.get(key) or ''
        data['serviceStatus'] = data.get('serviceStatus') or '待核验'
        data['sourceDate'] = data.get('sourceDate') or record.updated_at.date().isoformat()
    return data


router = APIRouter(prefix='/public', tags=['公开目录'])
seed = json.loads((SHARED / 'seed.json').read_text(encoding='utf-8'))


def price_json(db, record):
    data = public_json(record)
    station = db.get(Record, data.get('station')) if data.get('station') else None
    if station and station.module == 'stations': data['stationName'] = station.name
    return data


def published(db, module, statuses=None):
    return list(db.scalars(select(Record).where(Record.module == module, Record.status.in_(statuses or ['已收录', '已发布', '启用'])).order_by(Record.created_at)))


@router.get('/catalog/')
def catalog(db: Session = Depends(get_db)):
    from .test_content import public_metadata
    from .points_rules import rules
    from .marketing import reward_public
    categories = [record_json(r) for r in published(db, 'categories')]
    system = db.get(Record, 'settings-general')
    suggestions = sorted(published(db, 'model-suggestions', ['启用']), key=lambda r: (r.data.get('sort', 0), r.created_at, r.id))
    return {'categories': categories, 'pointRules': rules(db), 'rewards': [reward_public(db, r) for r in published(db, 'rewards', ['启用'])], 'models': [record_json(r) for r in published(db, 'models')],
            'modelSuggestions': [dict(modelId=r.name, sort=r.data.get('sort', 0)) for r in suggestions],
            'testContent': public_metadata(db),
            'settings': system.data if system else {}, 'sourceDate': seed['source']['capturedAt'], 'routes': [r for r in seed['routes'] if r['path'] != '/benefits'] + resource_routes()}


def resource_routes():
    from .free_resources import KINDS, PATHS
    return [dict(id='articles',path='/articles',internal='/articles',label='指南与评测',index=True), *[dict(id='free-resources-' + key, path=PATHS[key], internal=PATHS[key], label=label, index=True) for key, label in KINDS.items()]]


@router.get('/articles/')
def articles(page: int=Query(1,ge=1), db:Session=Depends(get_db)):
    from sqlalchemy import func
    query=select(Record).where(Record.module=='articles',Record.status=='已发布')
    total=db.scalar(select(func.count()).select_from(query.subquery()))
    rows=db.scalars(query.order_by(Record.created_at.desc(),Record.id).offset((page-1)*12).limit(12))
    fields={'id','name','slug','type','cover','summary','author','published','updated'}
    return dict(items=[{k:v for k,v in record_json(r).items()if k in fields}for r in rows],total=total,page=page,pageSize=12)


@router.get('/free-resources/')
def free_resources(kind: str = Query('deals', max_length=20), db: Session = Depends(get_db)):
    from .free_resources import public_resources
    return public_resources(db, kind)


@router.get('/localization/')
def localization(db: Session = Depends(get_db)):
    from .localization import public_bundle
    return public_bundle(db)


@router.get('/announcement/')
def site_announcement(response: Response, db: Session = Depends(get_db)):
    from .marketing import announcement
    response.headers['Cache-Control'] = 'no-store'
    return {'announcement': announcement(db)}


@router.get('/redirect/')
def resolve_redirect(path: str, db: Session = Depends(get_db)):
    row = db.get(PageRedirect, path)
    return {'destination': row.destination if row else None}


@router.get('/resources/')
def resources(db: Session = Depends(get_db)):
    return {'items': [record_json(r) for r in published(db, 'resources')]}


@router.get('/stations/')
def stations(category: str = '', q: str = '', model: str = '', payment: str = '', sort: str = 'recommended', page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100), db: Session = Depends(get_db)):
    rows = [public_json(r) for r in published(db, 'stations')]
    from .station_ranking import rankings, selected_ranking, order_key
    ranking = rankings(db, [r['id'] for r in rows])
    rows = [{**r, 'ranking': ranking[r['id']]} for r in rows]
    from .station_models import catalog_matches, model_identity
    configured_ids = [r.name for r in published(db, 'model-suggestions', ['启用'])]
    matches = catalog_matches(db, rows, [*configured_ids, model])
    rows = [{**r, 'catalogModelIds': matches.get(r['slug'], [])} for r in rows]
    if category:
        rows = [r for r in rows if category in r.get('categories', [r.get('category')])]
    if q:
        rows = [r for r in rows if q.lower() in (r['name'] + r.get('domain', '') + r.get('summary', '')).lower()]
    if model:
        target = model_identity(model)
        rows = [r for r in rows if model in r['models']
                or any(model_identity(value) == target for value in r['catalogModelIds'])
                or selected_ranking(r, model).get('reportCount', 0)]
    if payment:
        rows = [r for r in rows if payment in r.get('payments', [])]
    if sort == 'models':
        from .station_models import annotate
        rows = annotate(db, rows)
        rows.sort(key=lambda r: order_key(r, 'models', model))
    elif sort == 'newest': rows.sort(key=lambda r: r.get('listedAt') or r['created'], reverse=True)
    else: rows.sort(key=lambda r: order_key(r, sort, model))
    start = (page - 1) * page_size
    from .station_tests import station_summaries
    from .station_models import annotate
    page_rows = annotate(db, rows[start:start + page_size])
    tests = station_summaries(db, [row['id'] for row in page_rows])
    return {'items': [{**row, 'modelTests': tests[row['id']]} for row in page_rows], 'total': len(rows), 'page': page, 'pageSize': page_size}


@router.get('/stations/{slug}/models/')
def station_models(slug: str, q: str = Query('', max_length=180), page: int = Query(1, ge=1),
                   page_size: int = Query(32, ge=1, le=100), db: Session = Depends(get_db)):
    from .station_models import model_ids, catalog_meta
    row = db.scalar(select(Record).where(Record.module == 'stations', Record.slug == slug, Record.status == '已收录'))
    if not row: raise HTTPException(404, '中转站不存在或已隐藏')
    source = db.scalar(select(Record).where(Record.module == 'source-pricing', Record.slug == slug, Record.status == '已发布'))
    ids = model_ids(source.data) if source else []
    filtered = [model for model in ids if q.strip().casefold() in model.casefold()]
    start = (page - 1) * page_size
    return {**catalog_meta(source), 'items': [{'id': model} for model in filtered[start:start + page_size]],
            'known': bool(ids), 'total': len(filtered), 'page': page, 'pageSize': page_size}


@router.get('/stations/{slug}/model-tests/')
def model_test_history(slug: str, response: Response, kind: str = 'fingerprint', family: str = 'GPT',
                       model: str = Query('', max_length=180), group: str = Query('', max_length=240),
                       page: int = Query(1, ge=1, le=10000), db: Session = Depends(get_db)):
    from .station_tests import station_history
    response.headers['Cache-Control'] = 'no-store'
    return station_history(db, slug, kind, family, model, group, page)


@router.get('/reports/{id}/artwork/', response_class=HTMLResponse)
def report_artwork(id: str, request: Request, animated: bool = True, token: str = Query('', max_length=120),
                   db: Session = Depends(get_db)):
    from .security import session_user
    from .pelican_probe import artwork_document
    row = db.get(Report, id)
    user = session_user(request, db, required=False)
    public = row and row.status == '已通过' and row.visibility == '公开可见'
    shared = row and token and row.share_token and secrets.compare_digest(token, row.share_token) and row.evidence.get('success') and row.status not in ['已拒绝', '已驳回', '已隐藏', '已删除']
    owned = row and user and row.owner_id == user.id
    reviewer = False
    if row and user and not (public or shared or owned):
        from .admin_service import allowed_query
        from .catalog import module
        try:
            query, _ = allowed_query(db, user, module('reports'), 'view')
            reviewer = db.scalar(query.where(Report.id == id)) is not None
        except HTTPException as exc:
            if exc.status_code != 403: raise
    if not row or row.test_type != '鹈鹕测试' or not (public or shared or owned or reviewer):
        raise HTTPException(404, '画面不存在或尚未公开')
    try:
        markup = artwork_document(row.evidence.get('svg'), animated)
    except ValueError:
        raise HTTPException(404, '该报告未保存有效画面')
    return HTMLResponse(markup, headers={
        'Content-Security-Policy': "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox",
        'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer'})


@router.get('/stations/{slug}/')
def station(slug: str, db: Session = Depends(get_db)):
    row = db.scalar(select(Record).where(Record.module == 'stations', Record.slug == slug, Record.status == '已收录'))
    if not row:
        redirect = db.get(PageRedirect, '/stations/' + slug + '/')
        if redirect:
            return {'redirect': redirect.destination}
        raise HTTPException(404, '站点不存在或已下架')
    today = now().date().isoformat()
    notices = [public_json(r) for r in published(db, 'station-notices') if r.data.get('stationId') in [row.id, row.name] and (not r.data.get('start') or r.data['start'] <= today) and (not r.data.get('end') or r.data['end'] >= today)] if row.data.get('noticeDisplay') not in ['隐藏', '关闭'] else []
    notices.sort(key=lambda n: (n.get('pinned') == '是', n.get('start', ''), n.get('created', '')), reverse=True)
    reviews = [record_json(r) for r in published(db, 'reviews', ['已通过']) if r.data.get('stationId') == row.id]
    reports = db.scalars(select(Report).where(Report.station_id == row.id, Report.status == '已通过', Report.visibility == '公开可见').order_by(Report.created_at.desc()).limit(12))
    pricing = [price_json(db, r) for r in published(db, 'pricing') if r.data.get('stationId') == row.id or r.data.get('station') in [row.id, row.name]]
    source = db.scalar(select(Record).where(Record.module == 'source-pricing', Record.slug == slug, Record.status == '已发布'))
    from .station_models import catalog_meta
    station_data = {**public_json(row), **catalog_meta(source if source and source.status == '已发布' else None)}
    from .station_sources import public_snapshot
    from .station_detail import station_detail_evidence
    return {**station_data, 'channelSnapshot': public_snapshot(row), 'testEvidence': station_detail_evidence(db, row.id), 'notices': notices, 'reviews': reviews, 'reports': [dict(id=r.id, model=r.model, type=r.test_type, score=r.score, date=r.created_at.isoformat()) for r in reports], 'pricing': pricing, 'sourcePricing': {k:v for k,v in source.data.items() if k != 'billingRules'} if source else None}


@router.get('/station-comparison/')
def station_comparison(response: Response, stations: str = Query(max_length=450), model: str = Query('', max_length=180), db: Session = Depends(get_db)):
    from .station_comparison import comparison
    response.headers['Cache-Control'] = 'no-store'
    return comparison(db, stations.split(','), model)


@router.get('/pricing/')
def pricing(summary: bool = False, model: str | None = Query(None, max_length=180), catalog: bool = False, db: Session = Depends(get_db)):
    from .config import settings
    if settings().environment == 'production':
        from .public_pricing_cache import pricing_snapshots
        return pricing_snapshots.response((summary, model, catalog), lambda: pricing_payload(summary, db, model, catalog))
    return pricing_payload(summary, db, model, catalog)


def pricing_payload(summary, db, model=None, catalog=False):
    from .pricing_models import public_catalog as pricing_model_catalog
    from .pricing_projection import comparison_choices, select_model, source_models
    from .pricing_profiles import comparable
    source_rows = published(db, 'source-pricing')
    identities = {} if summary else pricing_model_catalog(db)
    selected = None
    station_ids = {}
    if not summary and (catalog or model is not None):
        identities, station_ids = comparison_choices(db, source_rows, identities)
        selected = select_model(model, identities['modelCatalog']) if not catalog else ''
    sources = []
    for row in source_rows:
        if summary:
            from .station_models import pricing_summary
            sources.append(pricing_summary(row))
            continue
        values = row.data.get('rows', [])
        if catalog:
            values = []
        elif model is not None:
            allowed = source_models(station_ids.get(row.slug), selected, identities['modelAliases'])
            values = [v for v in values if str((v.get('cells') or [''])[0]).strip() in allowed]
            if not values or row.slug not in station_ids:
                continue
        if catalog or model is not None:
            data = {k:v for k,v in record_json(row).items() if k in ['id', 'name', 'slug', 'station', 'headers', 'sourceUrl', 'dataAsOf', 'collectedAt', 'modelCount']}
        else:
            data = {k:v for k,v in record_json(row).items() if k != 'billingRules'}
        # Expose only quote amounts needed for comparisons, never full billing
        # rules or arbitrary adapter fields. Unknown units stay unverified.
        rows = []
        for value in values:
            item = {k:v for k,v in value.items() if k in ['cells', 'brand', 'ecosystem']}
            quote = value.get('pricing') or {}
            if quote:
                fields = ['currency', 'unit', 'input', 'output', 'cache', 'pricePerCall'] if quote.get('unitVerified') is True else []
                item['pricing'] = {k:quote[k] for k in fields if quote.get(k) is not None}
                item['pricing'].update(unitVerified=quote.get('unitVerified') is True,
                                       billingMode=str(quote.get('billingMode') or '')[:80],
                                       dynamic=bool(quote.get('billingExpression')))
                if comparable(quote):
                    if quote.get('tiers'):
                        item['pricing']['tiers'] = [{k:t.get(k) for k in ['minInputTokens', 'maxInputTokens', 'input', 'output', 'cache']} for t in quote['tiers']]
                    if quote.get('billingScope'):
                        item['pricing']['billingScope'] = str(quote['billingScope'])[:500]
                    item['pricing']['dynamic'] = False

            rows.append(item)
        data['rows'] = rows
        sources.append(data)
    items = [price_json(db, r) for r in published(db, 'pricing')]
    if catalog:
        items = []
    elif model is not None:
        items = [r for r in items if r.get('model') == selected]
    return {'items': items, 'source': sources,
            **({'selectedModel': selected, 'scoped': True} if model is not None else {}),
            **identities, 'dataAsOf': max((r.get('dataAsOf', '') for r in sources), default=seed['pricing']['dataAsOf'])}


@router.get('/coding-plans/')
def coding_plans(db: Session = Depends(get_db)):
    return {'items': [public_json(r) for r in published(db, 'coding-plans')]}


@router.get('/model-directory/')
def model_directory(slug: str = '', family: str = Query('', max_length=50), db: Session = Depends(get_db)):
    rows = published(db, 'model-directory', ['已发布'])
    if slug: rows = [r for r in rows if r.slug == slug]
    if family:
        from .station_ranking import model_family
        from .pricing_models import comparison_eligible
        rows = [r for r in rows if comparison_eligible(r) and model_family(str(r.data.get('modelId') or '')) == family]
    values = []
    for row in rows:
        data = public_json(row)
        if not slug:
            model = data['model']
            fields = ['modelId', 'releaseDate', 'modelType', 'contextTokens', 'maxOutputTokens', 'officialPricing', 'bestRelay', 'supportsReasoning', 'supportsToolCall', 'supportsStructuredOutput', 'openWeights', 'inputText', 'inputImage', 'inputAudio', 'inputVideo', 'inputPdf', 'outputText', 'outputImage', 'outputAudio', 'outputVideo']
            data['model'] = {k: model.get(k) for k in fields}
            data['model']['organization'] = {k: model['organization'].get(k) for k in ['organizationId', 'nameZh', 'nameEn', 'logoUrl']}
        values.append(data)
    return {'items': values, 'total': len(rows), 'updatedAt': max((r.data.get('collectedAt', '') for r in rows), default='')}


@router.get('/model-packages/')
def model_packages(slug: str = '', db: Session = Depends(get_db)):
    rows = published(db, 'model-packages', ['已发布'])
    if slug: rows = [r for r in rows if r.slug == slug]
    values = []
    for row in rows:
        data = public_json(row)
        if not slug: data['plans'] = [{k: p.get(k) for k in ['planName', 'planKey', 'prices', 'status']} for p in data['plans']]
        values.append(data)
    return {'items': values, 'total': len(rows), 'updatedAt': max((r.data.get('collectedAt', '') for r in rows), default='')}


@router.get('/content/')
def content(path: str = '/', db: Session = Depends(get_db)):
    target = path.rstrip('/') or '/'
    record = db.scalar(select(Record).where(Record.module == 'page-content', Record.slug == target, Record.status == '已发布'))
    seo = next((r for r in published(db, 'seo') if r.data.get('path', '').rstrip('/') == path.rstrip('/')), None)
    article = db.scalar(select(Record).where(Record.module == 'articles', Record.slug == target.removeprefix('/articles/'), Record.status == '已发布'))
    return {'page': record_json(record) if record else None, 'seo': record_json(seo) if seo else None, 'article': record_json(article) if article else None}


@router.get('/reports/')
def recent_reports(db: Session = Depends(get_db)):
    # Unscored fingerprint/artwork reports remain in their histories; they must
    # not displace scored results from the compact homepage cards.
    rows = db.execute(select(Report.id, Report.model, Report.test_type, Report.score, Report.station_id, Report.created_at).where(
        Report.status == '已通过', Report.visibility == '公开可见',
        Report.test_type.in_(['中转站检测', '糖果测试']), Report.score.between(0, 100),
    ).order_by(Report.created_at.desc(), Report.id.desc()).limit(6))
    return {'items': [dict(id=r.id, model=r.model, type=r.test_type, score=r.score, stationId=r.station_id, date=r.created_at.isoformat()) for r in rows]}


@router.get('/reports/{id}/')
def report(id: str, token: str = '', db: Session = Depends(get_db)):
    from .report_links import report_station
    r = db.get(Report, id)
    shared = bool(r and token and r.share_token and secrets.compare_digest(token, r.share_token) and r.evidence.get('success') and r.status not in ['已拒绝', '已驳回', '已隐藏', '已删除'])
    if not r or not (r.status == '已通过' and r.visibility == '公开可见' or shared):
        raise HTTPException(404, '报告不存在、尚未公开或分享已失效')
    evidence = {k: v for k, v in r.evidence.items() if not k.startswith('_')}
    if r.test_type == '鹈鹕测试': evidence.pop('svg', None)
    if r.test_type == '模型指纹':
        evidence = {**evidence, 'sharedSummary': True, 'samples': [{k: value for k, value in sample.items() if k in ['expectedCount', 'count', 'accepted', 'error']} for sample in evidence.get('samples', [])]}
    elif shared:
        evidence = {**evidence, 'sharedSummary': True, 'samples': [{k: value for k, value in sample.items() if k not in ['raw']} for sample in evidence.get('samples', [])]}
    return dict(id=r.id, model=r.model, type=r.test_type, score=r.score, date=r.created_at.isoformat(), evidence=evidence, visibility=r.visibility, station=report_station(db, r))


@router.get('/sitemap/')
def sitemap(db: Session = Depends(get_db)):
    from .public_discovery import sitemap_rows
    return sitemap_rows(db, seed['routes'] + resource_routes())


@router.get('/discovery/{kind}/')
def discovery(kind: str, db: Session = Depends(get_db)):
    from .public_discovery import discovery_data
    return discovery_data(db, kind)
