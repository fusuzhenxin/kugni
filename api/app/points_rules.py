"""A single editable reward definition drives display and future credits."""
from sqlalchemy import select

from .models import Record


def rules(db):
    from .member import TASKS
    overrides = {r.slug: r for r in db.scalars(select(Record).where(Record.module == 'points-rules'))}
    result = []
    for task in TASKS:
        row = overrides.get(task['id'])
        if row and row.status != '启用': continue
        result.append({**task, **({'name': row.name, 'points': row.data.get('points', task['points']),
            'description': row.data.get('description', task['description'])} if row else {})})
    return result


def amount(db, task_id):
    return next((t['points'] for t in rules(db) if t['id'] == task_id), 0)


def reward(db, user_id, task_id, event_key, title):
    from .member import award
    task = next((t for t in rules(db) if t['id'] == task_id), None)
    return task['points'] if task and award(db, user_id, event_key, title, task['points']) else 0


def seed_rules(db):
    from .member import TASKS
    existing = {r.slug for r in db.scalars(select(Record).where(Record.module == 'points-rules'))}
    added = False
    for task in TASKS:
        if task['id'] not in existing:
            db.add(Record(module='points-rules', slug=task['id'], name=task['name'], status='启用',
                data={'points':task['points'], 'description':task['description'], 'group':task['group'], 'status':'启用'}))
            added = True
    if added:
        from .cache import enqueue_invalidation
        enqueue_invalidation(db, 'points-rules')
