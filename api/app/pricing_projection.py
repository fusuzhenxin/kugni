"""Exact model projections and lightweight comparison choices."""
from collections import defaultdict
from sqlalchemy import select
from .models import Record


from .pricing_profiles import comparable


def comparison_choices(db, sources, identities):
    stations = {r.slug: r.id for r in db.scalars(select(Record).where(Record.module == 'stations', Record.status == '已收录'))}
    choices = {m['modelId']: dict(m) for m in identities['modelCatalog']}
    aliases = {(a['stationId'], a['sourceModelId']): a['modelId'] for a in identities['modelAliases']}
    listed, verified = defaultdict(set), defaultdict(set)
    for source in sources:
        sid = stations.get(source.slug)
        if not sid:
            continue
        for row in source.data.get('rows', []):
            cells = row.get('cells') or []
            raw = str(cells[0]).strip() if cells else ''
            model = aliases.get((sid, raw), raw)
            if model not in choices:
                continue
            listed[model].add(sid)
            if comparable(row.get('pricing') or {}):
                verified[model].add(sid)
    for model, item in choices.items():
        item.update(stationCount=len(listed[model]), verifiedCount=len(verified[model]))
    ordered = sorted(choices.values(), key=lambda m: (-m['verifiedCount'], -m['stationCount'], m['modelId']))
    return dict(modelCatalog=ordered, modelAliases=identities['modelAliases']), stations


def select_model(requested, choices):
    if not requested:
        return choices[0]['modelId'] if choices else ''
    prefixes = {'GPT': ('gpt-', 'o3', 'o4'), 'Claude': ('claude-',), 'Gemini': ('gemini-',), 'DeepSeek': ('deepseek-',)}
    if requested in prefixes:
        return next((m['modelId'] for m in choices if m['modelId'].startswith(prefixes[requested])), requested)
    return requested


def source_models(station_id, model, aliases):
    return {model, *(a['sourceModelId'] for a in aliases if a['stationId'] == station_id and a['modelId'] == model)}
