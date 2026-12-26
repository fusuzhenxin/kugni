"""Public, reviewed model-test histories, grouped by the exact requested model."""
import math
import re
from functools import lru_cache

from fastapi import HTTPException
from sqlalchemy import case, func, select

from .models import Record, Report

KINDS = {'fingerprint': '模型指纹', 'pelican': '鹈鹕测试'}
FAMILIES = [('Claude', r'claude|anthropic'), ('Gemini', r'gemini|gemma'), ('DeepSeek', r'deepseek'),
            ('Grok', r'grok'), ('Qwen', r'qwen|qwq'), ('Kimi', r'kimi|moonshot'), ('GLM', r'glm'),
            ('GPT', r'gpt|chatgpt|codex|^o[134](?:-|$)')]


def family_for(model):
    return next((name for name, pattern in FAMILIES if re.search(pattern, model, re.I)), 'Other')


def family_column():
    lower = func.lower(Report.model)
    return case(*[(lower.contains(token), name) for name, tokens in [
        ('Claude', ['claude', 'anthropic']), ('Gemini', ['gemini', 'gemma']), ('DeepSeek', ['deepseek']),
        ('Grok', ['grok']), ('Qwen', ['qwen', 'qwq']), ('Kimi', ['kimi', 'moonshot']), ('GLM', ['glm']),
        ('GPT', ['gpt', 'chatgpt', 'codex'])] for token in tokens],
        (lower.like('o1%') | lower.like('o3%') | lower.like('o4%'), 'GPT'), else_='Other')


def public_reports():
    return [Report.status == '已通过', Report.visibility == '公开可见', Report.test_type.in_(KINDS.values())]


@lru_cache(maxsize=1)
def known_models():
    from .modeltrace import bank
    return {r['id'].lower() for r in bank()['models']}


def probability(value):
    return float(value) if type(value) in [int, float] and math.isfinite(value) and 0 <= value <= 1 else None


def fingerprint_state(model, value, success):
    if success is False: return 'failed'
    if (not isinstance(value, dict) or not isinstance(value.get('prediction'), str) or not value['prediction']
            or type(value.get('usedOutputs')) is not int or value['usedOutputs'] < 3):
        return 'insufficient'
    declared = model.lower()
    if declared not in known_models(): return 'uncalibrated'
    confidence = probability(value.get('probability'))
    if confidence is None or confidence < .8: return 'uncertain'
    return 'match' if value['prediction'].lower() == declared else 'different'


def projection():
    # Avoid loading raw responses, credentials or large SVG documents into lists.
    e = Report.evidence
    return [Report.id, Report.station_id, Report.model, Report.test_type, Report.created_at,
            e['fingerprint'].label('fingerprint'), e['success'].as_boolean().label('success'),
            e['group'].label('group_name'), e['elapsedMs'].label('elapsed'),
            e['animationDetected'].as_boolean().label('animation'), e['codePresent'].as_boolean().label('code'),
            e['complete'].as_boolean().label('complete')]


def group_name(row):
    return row.group_name[:240] if isinstance(row.group_name, str) else ''


def history_row(row, detailed=False):
    value = row.fingerprint if isinstance(row.fingerprint, dict) else {}
    result = {'id': row.id, 'model': row.model, 'group': group_name(row), 'date': row.created_at.isoformat(),
              'type': row.test_type, 'href': '/tools/api-check/reports/' + row.id + '/',
              'complete': row.complete, 'elapsedMs': row.elapsed if type(row.elapsed) in [int, float] else None}
    if row.test_type == '模型指纹':
        result['state'] = fingerprint_state(row.model, value, row.success)
        if detailed:
            result['fingerprint'] = {k: value.get(k) if isinstance(value.get(k), str) else None
                                     for k in ['prediction', 'predictionName', 'family', 'state']}
            result['fingerprint']['usedOutputs'] = value.get('usedOutputs') if type(value.get('usedOutputs')) is int else 0
            result['fingerprint']['probability'] = probability(value.get('probability'))
            result['fingerprint']['candidates'] = [
                {k: c.get(k) for k in ['model', 'name', 'family']} | {'probability': probability(c.get('probability'))}
                for c in (value.get('candidates') or [])[:5] if isinstance(c, dict) and isinstance(c.get('model'), str)]
            metadata = value.get('bank') if isinstance(value.get('bank'), dict) else {}
            result['fingerprint']['bank'] = {k: metadata.get(k) for k in ['models', 'builtAt', 'source']}
    else:
        result.update(state='generated' if row.success else 'failed', animationDetected=row.animation is True,
                      codePresent=row.code is True, artworkUrl='/api/v1/public/reports/' + row.id + '/artwork/' if row.success else None)
    return result


def station_summaries(db, ids):
    if not ids: return {}
    family = family_column()
    ranked = select(Report.id, func.row_number().over(partition_by=[Report.station_id, family, Report.test_type],
                    order_by=[Report.created_at.desc(), Report.id.desc()]).label('position')).where(
                    *public_reports(), Report.station_id.in_(ids)).subquery()
    rows = db.execute(select(*projection()).join(ranked, Report.id == ranked.c.id).where(ranked.c.position <= 20)
                      .order_by(Report.created_at.desc(), Report.id.desc())).all()
    result = {identity: [] for identity in ids}
    for identity in ids:
        station_rows = [row for row in rows if row.station_id == identity]
        families = list(dict.fromkeys(['GPT', 'Claude', *[family_for(row.model) for row in station_rows]]))
        for family in families:
            members = [row for row in station_rows if family_for(row.model) == family]
            latest = members[0] if members else None
            chosen = [row for row in members if row.model == latest.model and group_name(row) == group_name(latest)] if latest else []
            fingerprints = [history_row(row) for row in chosen if row.test_type == '模型指纹']
            pelicans = [row for row in chosen if row.test_type == '鹈鹕测试']
            result[identity].append({'family': family, 'model': latest.model if latest else '',
                'group': group_name(latest) if latest else '', 'updatedAt': latest.created_at.isoformat() if latest else None,
                'fingerprint': {'history': list(reversed(fingerprints)), 'total': len(fingerprints),
                                'matched': sum(row['state'] == 'match' for row in fingerprints)},
                'pelican': {'count': len(pelicans), 'updatedAt': pelicans[0].created_at.isoformat() if pelicans else None}})
    return result


def station_history(db, slug, kind, family='GPT', model='', group='', page=1):
    station = db.scalar(select(Record).where(Record.module == 'stations', Record.status == '已收录', Record.slug == slug))
    if not station: raise HTTPException(404, '站点不存在或已下架')
    if kind not in KINDS or family not in [*dict(FAMILIES), 'Other']:
        raise HTTPException(422, '请选择有效检测类型和模型家族')
    common = [*public_reports(), Report.station_id == station.id, family_column() == family]
    group_field = Report.evidence['group'].as_string()
    available = db.execute(select(Report.model, group_field.label('group_name'),
                                  func.max(Report.created_at).label('latest')).where(*common)
                           .group_by(Report.model, group_field)
                           .order_by(func.max(Report.created_at).desc()).limit(300)).all()
    models = [{'model': row.model, 'group': group_name(row)} for row in available]
    if not model and models: model, group = models[0]['model'], models[0]['group']
    if model and not any(row['model'] == model and row['group'] == group for row in models):
        raise HTTPException(404, '该型号或分组暂无公开记录')
    group_filter = func.coalesce(Report.evidence['group'].as_string(), '') == group
    filters = [*common, Report.model == model, group_filter, Report.test_type == KINDS[kind]]
    total = db.scalar(select(func.count()).select_from(Report).where(*filters)) or 0
    size = 6 if kind == 'pelican' else 20
    rows = db.execute(select(*projection()).where(*filters).order_by(Report.created_at.desc(), Report.id.desc())
                      .offset((page - 1) * size).limit(size)).all()
    items = [history_row(row, True) for row in rows]
    return {'station': {'id': station.id, 'name': station.name, 'slug': slug}, 'kind': kind, 'family': family,
            'model': model, 'group': group, 'models': models, 'items': items, 'total': total, 'page': page, 'pageSize': size}
