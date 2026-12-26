"""Create one explicitly labeled local demo; never seeds real prizes or fake entries."""
import sys
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'api'))
from app.cache import enqueue_invalidation, flush_invalidations
from app.db import SessionLocal
from app.lottery import validate_round
from app.models import Record
from app.seed import seed_database

seed_database()
with SessionLocal() as db:
    identity = 'lottery-demo-round'
    if not db.get(Record, identity):
        clock = datetime.now(ZoneInfo('Asia/Shanghai'))
        values = dict(name='AI 额度体验抽奖 · 演示轮次', description='体验完整的报名、编号、开奖与历史记录流程。奖品仅作演示，不扣积分、不发放真实 API Key。', mode='演示活动',
                      prizeName='演示 API 额度', prizeValue='$100（演示）', prizeCount=5, cost=20, perUserLimit=3,
                      startsAt=(clock-timedelta(hours=1)).isoformat(timespec='minutes'),
                      closesAt=(clock+timedelta(days=3)).isoformat(timespec='minutes'),
                      drawAt=(clock+timedelta(days=3,hours=2)).isoformat(timespec='minutes'),
                      publishAt=(clock+timedelta(days=3,hours=2)).isoformat(timespec='minutes'), status='已发布')
        validate_round(values)
        db.add(Record(id=identity, module='lottery-rounds', name=values['name'], status='已发布', data=values))
        enqueue_invalidation(db, 'free-resources')
        db.commit()
        print('Created demo round: no points charged and no real prizes.')
    else:
        print('Demo already exists; preserving its configuration and records.')
flush_invalidations()
