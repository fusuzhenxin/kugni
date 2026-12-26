"""Import explicitly fetched public New API catalogs; preserve operator settings."""
import argparse
import json
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'api'))
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Record, User
from app.station_models import model_ids
from app.station_pricing import persist_pricing
from app.station_sources import validate_task
from app.localization import sync_record
from app.cache import flush_invalidations


def apply(path):
    results = []
    rows = json.loads(Path(path).read_text(encoding='utf-8-sig'))
    with SessionLocal() as db:
        owner = db.scalar(select(User).where(User.role_id == 'super', User.enabled.is_(True)))
        if not owner: raise ValueError('An enabled platform administrator is required')
        for index, item in enumerate(rows):
            if not item.get('ok'): continue
            source = item['snapshot']
            ids = model_ids(source)
            if not ids or len(ids) != source.get('modelCount'): raise ValueError('Invalid exact-model count')
            station = db.scalar(select(Record).where(Record.module == 'stations', Record.slug == item['slug']))
            if not station: raise ValueError('Station is not enrolled')
            base = source['sourceApiUrl'].removesuffix('/api/pricing')
            task = db.scalar(select(Record).where(Record.module == 'station-sync-tasks', Record.data['station'].as_string() == station.id,
                                                  Record.data['sourceBaseUrl'].as_string() == base))
            if not task and (urlparse(base).hostname or '').removeprefix('www.') != (urlparse(station.data['domain']).hostname or '').removeprefix('www.'):
                raise ValueError('Catalog host is not the enrolled provider or an existing authorized collection base')
            if not task:
                task = Record(module='station-sync-tasks', name=station.name + ' 模型与报价采集', owner_id=owner.id, status='启用',
                    data=dict(station=station.id, sourceBaseUrl=base, sourceAdapter='New API 公开接口', datasets=['模型与报价'],
                              schedule='每日定时', dailyTime=f'07:{index * 2:02d}', interval=1440, status='启用'))
                db.add(task);db.flush()
            cfg = {**task.data, 'datasets': list(dict.fromkeys([*task.data.get('datasets', []), '模型与报价']))}
            cfg.setdefault('pricingAdapter', 'New API 公开报价')
            cfg.setdefault('priceCurrency', '未确认')
            validate_task(db, cfg, task)
            task.data = cfg
            task.version = (task.version or 0) + 1
            persist_pricing(db, station, source, task)
            db.flush()
            sync_record(db, station)
            results.append({'slug': station.slug, 'models': len(ids), 'schedule': cfg['schedule'], 'dailyTime': cfg.get('dailyTime'), 'enabled': task.status == '启用'})
        db.commit()
    flush_invalidations()
    print(json.dumps(results, ensure_ascii=True))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('path')
    apply(parser.parse_args().path)
