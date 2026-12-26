"""Authorized execution evidence and non-secret Key/model routing metadata."""
from .catalog import module
from .models import Record, Report, User


def execution_detail(db, user, job):
    from .admin_service import allowed_query, serialize
    from fastapi import HTTPException

    targets = []
    for target in job.targets:
        key = db.get(Record, target.get('keyId')) if target.get('keyId') else None
        station = db.get(Record, target.get('station')) if target.get('station') else None
        targets.append({
            'model': target.get('model', ''), 'protocol': target.get('protocol', ''),
            'items': target.get('items', []), 'keyId': target.get('keyId'),
            'keyName': key.name if key and key.module == 'test-keys' else '临时 Key' if not target.get('keyId') else 'Key 已移除',
            'stationName': station.name if station and station.module == 'stations' else '未关联站点',
        })
    try:
        query, _ = allowed_query(db, user, module('reports'), 'view')
    except HTTPException as exc:
        if exc.status_code != 403:
            raise
        reports, visible = [], False
    else:
        reports = [serialize(db, r) for r in db.scalars(query.where(Report.execution_id == job.id).order_by(Report.created_at, Report.id))]
        visible = True
    for report in reports:
        report['evidence'] = dict(report['evidence'])
        report['routing'] = report['evidence'].pop('_executionTarget', None)
        if not report['routing']:
            candidates = [t for t in targets if t['model'] == report['modelId'] and report['type'] in t['items']]
            report['routing'] = candidates[0] if len(candidates) == 1 else None
    actor = db.get(User, job.owner_id) if job.owner_id else None
    return {**serialize(db, job), 'targets': targets, 'reports': reports, 'reportsAvailable': visible,
            'completed': job.completed, 'total': job.total,
            'startedAt': job.started_at.isoformat() if job.started_at else None,
            'finishedAt': job.finished_at.isoformat() if job.finished_at else None,
            'trigger': '定时触发' if job.dedupe_key else '手动触发',
            'operator': actor.name if actor else '系统',
            'liveProgress': job.settings.get('_progress', {})}
