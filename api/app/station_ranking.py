"""Batch public rankings from one comparable test suite; never source snapshots."""
import math
import re
from collections import defaultdict
from datetime import timedelta
from statistics import median

from sqlalchemy import select

from .models import Report, now
from .station_tests import family_for

VERSION = 'veridrop-basic-14-v1'
WINDOW_DAYS = 30


def model_key(value):
    # Case/whitespace normalization only: model versions and suffixes stay distinct.
    return str(value or '').strip().lower()


def model_family(value):
    family = family_for(value)
    if family != 'Other': return family
    return next((name for name, pattern in [
        ('豆包', r'doubao|seedance|seedream|seed-|bytedance'), ('MiniMax', r'minimax|abab|hailuo'),
        ('Meta', r'meta|llama'), ('MiMo', r'mimo|xiaomi'), ('Mistral', r'mistral|mixtral|codestral|devstral|pixtral'),
        ('Hunyuan', r'hunyuan|混元'), ('StepFun', r'stepfun|step-'), ('Baichuan', r'baichuan'),
        ('Yi', r'^yi(?:-|$)'), ('Cohere', r'cohere|^command(?:-|$)'), ('ERNIE', r'ernie|wenxin'),
        ('Perplexity', r'perplexity|sonar')
    ] if re.search(pattern, value, re.I)), 'Other')


def number(value, lower=0, upper=None):
    return value if type(value) in [int, float] and math.isfinite(value) and value >= lower and (upper is None or value <= upper) else None


def summarize(rows):
    scores = [r['score'] for r in rows if r['score'] is not None]
    latency = [r['latency'] for r in rows if r['latency'] is not None]
    attempts = sum(r['attempts'] for r in rows)
    successes = sum(r['successes'] for r in rows)
    test_score = median(scores) if scores else None
    ms = median(latency) if latency else None
    availability = successes / attempts * 100 if attempts else None
    speed_score = 100 / (1 + ms / 1000) if ms is not None else None
    composite = .5 * test_score + .3 * availability + .2 * speed_score if all(v is not None for v in [test_score, availability, speed_score]) else None
    return dict(composite=round(composite, 4) if composite is not None else None,
                testScore=round(test_score, 4) if test_score is not None else None,
                availability=round(availability, 4) if availability is not None else None,
                latencyMs=round(ms, 4) if ms is not None else None,
                latencyScore=round(speed_score, 4) if speed_score is not None else None,
                scoreCount=len(scores), latencyCount=len(latency), reportCount=len(rows),
                requestCount=attempts, successCount=successes,
                updatedAt=max((r['at'] for r in rows), default=None))


def rankings(db, station_ids):
    if not station_ids: return {}
    at, e = now(), Report.evidence
    rows = db.execute(select(Report.station_id, Report.model, Report.score, Report.created_at,
        e['version'].label('suite_version'), e['complete'].as_boolean().label('complete'),
        e['manual'].as_boolean().label('manual'), e['cancelled'].as_boolean().label('cancelled'),
        e['counted'].label('counted'),
        e['requestCount'].label('attempts'), e['successCount'].label('successes'), e['ttftMs'].label('latency'),
    ).where(Report.station_id.in_(station_ids), Report.status == '已通过', Report.visibility == '公开可见',
            Report.test_type == '中转站检测', Report.created_at >= at-timedelta(days=WINDOW_DAYS),
            Report.created_at <= at)).all()
    grouped = defaultdict(list)
    for row in rows:
        if row.suite_version != VERSION or row.manual is True or row.cancelled is True: continue
        # Stopped/failed requests still affect availability; partial tests do not
        # receive a comparable quality score. A failed request has no TTFT.
        score = number(row.score, upper=100) if row.complete is True and type(row.counted) is int and row.counted >= 5 else None
        attempts, successes = row.attempts, row.successes
        valid_counts = type(attempts) is int and type(successes) is int and 0 < attempts <= 1000 and 0 <= successes <= attempts
        latency = number(row.latency) if valid_counts and successes > 0 else None
        if not valid_counts: attempts, successes = 0, 0
        if score is None and not attempts and latency is None: continue
        grouped[row.station_id].append(dict(model=model_key(row.model), family=model_family(row.model), score=score,
            attempts=attempts, successes=successes, latency=latency, at=row.created_at.isoformat()))
    result = {}
    for identity in station_ids:
        station_rows = grouped[identity]
        models, families = defaultdict(list), defaultdict(list)
        for row in station_rows:
            models[row['model']].append(row)
            families[row['family']].append(row)
        result[identity] = {**summarize(station_rows), 'windowDays': WINDOW_DAYS, 'suiteVersion': VERSION,
                           'byModel': {key: summarize(values) for key, values in models.items()},
                           'byFamily': {key: summarize(values) for key, values in families.items()}}
    return result


def selected_ranking(station, model=''):
    data = station.get('ranking') or {}
    if not model or model == '全部': return data
    target = model_key(model)
    exact = data.get('byModel', {}).get(target)
    if exact is not None: return exact
    # Only a family label selects the family aggregate; a missing exact model
    # must never borrow the score of a different model in that family.
    aliases = {'openai': 'GPT', 'gpt': 'GPT', 'anthropic': 'Claude', 'claude': 'Claude', 'google': 'Gemini'}
    family = aliases.get(target, next((key for key in data.get('byFamily', {}) if model_key(key) == target), ''))
    return data.get('byFamily', {}).get(family, {})


def order_key(station, sort='recommended', model=''):
    r = selected_ranking(station, model)
    descending = lambda key: -r[key] if r.get(key) is not None else math.inf
    latency = r.get('latencyMs') if r.get('latencyMs') is not None else math.inf
    manual = number(station.get('rank'), lower=1) or math.inf
    tie = (manual, str(station.get('created', '')), station['id'])
    if sort == 'models': return (-(station['modelCount'] if station.get('modelCount') is not None else -1), *tie)
    if sort == 'latency': return (latency, descending('testScore'), *tie)
    if sort == 'uptime': return (descending('availability'), descending('testScore'), latency, *tie)
    if sort == 'score' or sort == 'recommended' and model and model != '全部':
        return (descending('testScore'), descending('availability'), latency, *tie)
    return (descending('composite'), descending('testScore'), descending('availability'), latency, *tie)
