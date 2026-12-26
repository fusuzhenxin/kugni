"""Run only the selected free-offer collector; never starts other scheduled jobs."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'api'))

from app.db import SessionLocal
from app.models import Record, now
from app.collection import process_collection, queue_collection
from app.free_resources import seed_resources
from app.cache import flush_invalidations


def main():
    with SessionLocal() as db:
        seed_resources(db)
        db.flush()
        task = db.get(Record, 'free-resource-collection')
        run = queue_collection(db, task)
        run.status = '采集中'
        run.data = {**run.data, 'trigger': '手动初始化', 'startedAt': now().isoformat(), 'heartbeat': now().isoformat()}
        identity = run.id
        db.commit()
    process_collection(identity)
    with SessionLocal() as db:
        run = db.get(Record, identity)
        print('Free resources collection:', run.status, 'items:', run.data.get('resourceCount', 0))
        print('Local images:', run.data.get('resourceImages', {}))
        if run.status != '已完成': raise RuntimeError(run.data.get('error', 'Collection failed'))
    flush_invalidations()


if __name__ == '__main__': main()
