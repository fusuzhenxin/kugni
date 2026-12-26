"""Idempotent public channel refresh schedules for explicitly enrolled partners."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'api'))
from app.db import SessionLocal
from app.models import Record
from app.station_sources import validate_task


def configure():
    results = []
    with SessionLocal() as db:
        for slug in ['nftai', 'buytoken', 'zhenapi', 'codecat']:
            source = db.get(Record, 'public-source-' + slug)
            if not source: raise ValueError('Enroll partner stations first: ' + slug)
            identity = 'public-status-' + slug
            task = db.get(Record, identity)
            if task:
                results.append(dict(slug=slug, preserved=True)); continue
            cfg = {**source.data, 'name': source.name.replace('公开资料更新', '公开渠道状态更新'),
                   'datasets': ['渠道状态'], 'interval': 15, 'schedule': '间隔执行', 'status': '启用'}
            validate_task(db, cfg)
            task = Record(id=identity, module='station-sync-tasks', owner_id=source.owner_id,
                          name=cfg['name'], status='启用', data=cfg)
            db.add(task)
            results.append(dict(slug=slug, interval=15, created=True))
        db.commit()
    print(json.dumps(results, ensure_ascii=True))


if __name__ == '__main__': configure()
