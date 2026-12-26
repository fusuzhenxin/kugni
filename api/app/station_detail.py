"""Compact public evidence for station details; approval is not a test verdict."""
from collections import Counter, defaultdict
from datetime import timedelta, timezone
from statistics import median

from sqlalchemy import select

from .models import Report, now
from .station_tests import fingerprint_state


def station_detail_evidence(db, station_id):
    at = now()
    e = Report.evidence
    # Project only the fields needed here. Raw prompts, responses, owner IDs and
    # credentials never enter this public detail payload.
    rows = db.execute(select(
        Report.id, Report.model, Report.test_type, Report.score, Report.created_at,
        e['verdict'].label('verdict'), e['success'].as_boolean().label('success'),
        e['checks'].label('checks'), e['fingerprint'].label('fingerprint'),
        e['elapsedMs'].label('elapsed_ms'), e['correct'].label('correct'),
        e['total'].label('total'), e['ttftMs'].label('ttft_ms'),
    ).where(Report.station_id == station_id, Report.status == '已通过',
            Report.visibility == '公开可见', Report.created_at >= at - timedelta(days=60),
            Report.created_at <= at)
      .order_by(Report.created_at.desc(), Report.id.desc())).all()

    def score(row):
        return row.score if row.test_type not in ['模型指纹', '鹈鹕测试'] and type(row.score) in [int, float] and 0 <= row.score <= 100 else None

    def verdict(row):
        # A reviewed low-quality test is still public. Never count moderation
        # approval, transport success or an arbitrary score threshold as a pass.
        return True if row.verdict == '通过' else False if row.verdict in ['未通过', '留意'] else None

    def link(row):
        return '/tools/api-check/reports/' + row.id + '/'

    def brief(row):
        return dict(id=row.id, model=row.model, type=row.test_type, score=score(row),
                    date=row.created_at.isoformat(), href=link(row), verdict=row.verdict,
                    elapsedMs=row.elapsed_ms if type(row.elapsed_ms) in [int, float] else None)

    recent = [r for r in rows if r.created_at >= at - timedelta(days=30) and score(r) is not None]
    evaluated = [r for r in recent if verdict(r) is not None]
    grouped = defaultdict(list)
    failures = Counter()
    for row in recent:
        grouped[row.model].append(row)
        for check in row.checks if isinstance(row.checks, list) else []:
            if isinstance(check, dict) and check.get('status') in ['fail', 'error']:
                label = check.get('label')
                if isinstance(label, str): failures[label[:120]] += 1
    models = [dict(model=model, count=len(items), passed=sum(verdict(r) is True for r in items),
                   failed=sum(verdict(r) is False for r in items),
                   unknown=sum(verdict(r) is None for r in items),
                   medianScore=median([score(r) for r in items]), latest=brief(items[0]))
              for model, items in grouped.items()]
    fingerprint, candy, pelican = [], [], []
    for row in rows:
        if row.test_type == '模型指纹' and len(fingerprint) < 6:
            value = row.fingerprint if isinstance(row.fingerprint, dict) else {}
            state = fingerprint_state(row.model, value, row.success)
            fingerprint.append({**brief(row), 'state': state,
                                'prediction': value.get('predictionName') or value.get('prediction')})
        elif row.test_type == '糖果测试' and len(candy) < 4:
            candy.append({**brief(row), 'correct': row.correct, 'total': row.total})
        elif row.test_type == '鹈鹕测试' and len(pelican) < 6:
            pelican.append({**brief(row), 'success': row.success is True,
                            'artworkUrl': '/api/v1/public/reports/' + row.id + '/artwork/' if row.success is True else None})
    # UTC timestamps are converted to Beijing dates before counting active days.
    active_days = {r.created_at.replace(tzinfo=timezone.utc).astimezone(timezone(timedelta(hours=8))).date() for r in rows}
    return dict(generatedAt=at.isoformat(), total30=len(recent), passed30=sum(verdict(r) is True for r in recent),
                evaluated30=len(evaluated), medianScore30=median([score(r) for r in recent]) if recent else None,
                total60=len(rows), activeDays60=len(active_days), latestAt=rows[0].created_at.isoformat() if rows else None,
                models=models, failures=[dict(label=label, count=count) for label, count in failures.most_common(5)],
                fingerprint=fingerprint, candy=candy, pelican=pelican,
                reports=[brief(r) for r in rows[:30]],
                latencyHistory=[dict(at=r.created_at.isoformat(), ms=r.ttft_ms, model=r.model, href=link(r))
                                for r in reversed(rows) if type(r.ttft_ms) in [int, float] and r.ttft_ms >= 0])
