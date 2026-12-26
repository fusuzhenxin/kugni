"""Explicit curated relay enrollment, with repeatable local asset import.

No account registration, model calls, startup seed changes or ranking deployment.
The existing metadata worker handles subsequent updates through admin tasks.
"""
import argparse
import hashlib
import io
import json
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'api'))

from PIL import Image
from sqlalchemy import select

from app.cache import enqueue_invalidation, flush_invalidations
from app.catalog import MODULES
from app.admin_service import validate_values
from app.channel_history import merge_snapshot
from app.config import settings
from app.db import SessionLocal
from app.localization import builtins, sync_record
from app.models import AuditLog, Record, User, now
from app.station_pricing import persist_pricing
from app.station_sources import import_notices, validate_task


def hostname(value):
    parsed = urlparse(value)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError('需要无账号信息的 HTTPS 官网地址')
    return parsed.hostname.lower().removeprefix('www.')


def validate(manifest, assets):
    items = manifest.get('items')
    if not isinstance(items, list) or not 1 <= len(items) <= 10:
        raise ValueError('仅支持少量经人工核实的公益站清单')
    slugs, domains = set(), set()
    model_options = set(next(f['options'] for f in MODULES['stations']['fields'] if f['key'] == 'models'))
    for item in items:
        slug, domain = item['slug'], hostname(item['domain'])
        if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', slug) or slug in slugs or domain in domains:
            raise ValueError('站点标识或域名重复')
        if hostname(item['registerUrl']) != domain or not item.get('references'):
            raise ValueError('注册入口必须属于官网，且需要公开资料依据')
        if set(item.get('models', [])) - model_options:
            raise ValueError('模型筛选标签需要使用后台已有分类，完整型号放入型号目录')
        if item.get('kind', '公益站') not in ['公益站', '商业站']:
            raise ValueError('需明确站点的实际服务类型')
        if len(item['listBenefit']) > 80:
            raise ValueError('列表福利文案过长')
        name = Path(item['logo']).name
        if item['logo'] != '/uploads/public-stations/' + name or not re.fullmatch(r'public-[a-z0-9-]+\.webp', name):
            raise ValueError('图标路径无效')
        data = (assets / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != item['logoSha256']:
            raise ValueError('图标摘要不一致')
        with Image.open(io.BytesIO(data)) as image:
            if image.format != 'WEBP' or max(image.size) > 256:
                raise ValueError('需使用已校验并去除元数据的本地 WebP 图标')
            image.verify()
        slugs.add(slug); domains.add(domain)
    return items


def enroll(manifest, assets, dry_run=False):
    items = validate(manifest, assets)
    results = []
    with SessionLocal() as db:
        owner = db.scalar(select(User).where(User.role_id == 'super', User.enabled.is_(True)))
        if not owner: raise ValueError('需要启用的超级管理员')
        all_stations = list(db.scalars(select(Record).where(Record.module == 'stations')))
        for item in items:
            slug = item['slug']
            existing = next((r for r in all_stations if r.slug == slug or (urlparse(r.data.get('domain', '')).hostname or '').lower().removeprefix('www.') == hostname(item['domain'])), None)
            if existing:
                results.append(dict(slug=slug, created=False, preserved=True))
                continue  # Explicit repeats never overwrite operator edits or schedules.
            result = dict(slug=slug, created=True, models=item.get('snapshot', {}).get('pricing', {}).get('modelCount'),
                          notices=len(item.get('snapshot', {}).get('notices', [])), blocked=bool(item.get('collectionBlocked')))
            results.append(result)
            if dry_run: continue
            destination = Path(settings().storage_dir) / 'uploads' / 'public-stations' / Path(item['logo']).name
            destination.parent.mkdir(parents=True, exist_ok=True)
            if destination.exists():
                if hashlib.sha256(destination.read_bytes()).hexdigest() != item['logoSha256']: raise ValueError('已有图标文件内容冲突')
            else:
                shutil.copyfile(assets / destination.name, destination)
            data = {key: item[key] for key in ['name', 'summary', 'description', 'domain', 'registerUrl', 'logo', 'models', 'tags', 'listBenefit', 'seoTitle', 'seoDescription', 'sourceDate']}
            category = item.get('category', 'public-service')
            categories = item.get('categories', [category] if category else [])
            if set(categories) - {r.slug for r in db.scalars(select(Record).where(Record.module == 'categories'))}:
                raise ValueError('站点分类必须已存在')
            data.update(slug=slug, category=category, categories=categories, kind=item.get('kind', '公益站'), status='已收录',
                        listedAt=item['sourceDate'], serviceStatus='待核验', noticeDisplay='开启',
                        payments=[], invoice='未确认', refund='未确认', minRecharge='', promo='',
                        source=item['domain'], sourceUptime=None, sourceLatency=None,
                        _publicEnrollment=manifest['batch'], _sourceReferences=item['references'],
                        _observedEcosystems=item.get('observedEcosystems', []), _logoSource=item['logoSource'],
                        _collectionNote=item.get('collectionNote') or item.get('collectionBlocked', ''))
            extras = item.get('stationFields', {})
            allowed_extras = {'protocols', 'apiBase', 'docsUrl', 'pricingUrl', 'statusUrl', 'signupBonus', 'payments', 'currencies', 'serviceNote', 'policyNotes', 'contact', 'email', 'github'}
            if set(extras) - allowed_extras:
                raise ValueError('补充资料含不支持的字段')
            data.update(extras)
            validate_values(db, MODULES['stations'], {k:v for k,v in data.items() if k in {f['key'] for f in MODULES['stations']['fields']}})
            station = Record(id='station-public-' + slug, module='stations', slug=slug, name=item['name'],
                             status='已收录', owner_id=owner.id, data=data)
            db.add(station); db.flush()
            cfg = dict(name=item['name'] + ' 公开资料更新', station=station.id, sourceBaseUrl=item['domain'],
                       sourceAdapter='New API 公开接口', datasets=item.get('datasets', ['站点公告', '模型与报价']),
                       pricingAdapter='New API 公开报价', priceCurrency='未确认', connection='直连', noticePolicy='自动发布',
                       schedule='每日定时', dailyTime=item.get('dailyTime', '05:00'), interval=1440,
                       status='停用' if item.get('collectionBlocked') else '启用')
            source_options = item.get('collectionConfig', {})
            if set(source_options) - {'statusAdapter', 'statusPageUrl', 'pricingAdapter'}:
                raise ValueError('不支持的采集来源选项')
            cfg.update(source_options)
            task = None
            if item.get('collectionTask', True):
                validate_task(db, cfg)
                task = Record(id='public-source-' + slug, module='station-sync-tasks', owner_id=owner.id,
                              name=cfg['name'], status=cfg['status'], data=cfg)
                db.add(task); db.flush()
            snapshot = item.get('snapshot', {})
            if snapshot.get('pricing'):
                if task is None: raise ValueError('自动报价快照需关联已配置的采集任务')
                persist_pricing(db, station, snapshot['pricing'], task)
            if snapshot.get('channels'):
                station.data = {**station.data, '_channelSnapshot': merge_snapshot(None, snapshot['channels'])}
            imported = import_notices(db, station, snapshot.get('notices', []), cfg)
            if snapshot and task:
                at = snapshot.get('pricing', {}).get('collectedAt') or now().isoformat()
                initial_errors = {'采集连接': item['collectionBlocked']} if item.get('collectionBlocked') else {}
                initial_state = '部分成功' if initial_errors else '已完成'
                db.add(Record(id='public-enrollment-run-' + slug, module='station-sync-runs', owner_id=owner.id,
                              name=task.name, status=initial_state, data={'taskId': task.id, 'station': station.id,
                              'trigger': '已核实公开资料导入', 'noticeCount': imported, 'channelCount': len(snapshot.get('channels', {}).get('channels', [])),
                              'modelCount': result['models'], 'quoteCount': len(snapshot.get('pricing', {}).get('rows', [])),
                              'finishedAt': at, 'warnings': snapshot.get('channels', {}).get('historyWarnings', []) if snapshot.get('channels') else ['公开接口未返回渠道监测项，不视为渠道健康'], 'errors': initial_errors}))
                task.data = {**task.data, 'lastResult': initial_state, 'lastRun': at, 'lastErrors': initial_errors}
            elif task:
                task.data = {**task.data, 'lastResult': '需要访问验证', 'lastErrors': {'来源': item['collectionBlocked']}}
            dictionary = {**builtins(), item['name']: item['englishName'], item['summary']: item['englishSummary'],
                          item['description']: item['englishDescription'], item['listBenefit']: item['englishBenefit'],
                          item['seoTitle']: item['englishTitle'], item['seoDescription']: item['englishSEODescription'],
                          '公益API': 'Community API', '免费额度': 'Free credits'}
            sync_record(db, station, dictionary)
            enqueue_invalidation(db, 'stations', station.slug)
            db.add(AuditLog(user_id=owner.id, action='import', module='stations', target_id=station.id,
                            data={'batch': manifest['batch'], 'source': item['domain'], 'publicService': 'public-service' in categories}))
        if not dry_run: db.commit()
    if not dry_run: flush_invalidations()
    return results


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--manifest', type=Path, default=ROOT / 'shared/public-stations-20261205.json')
    parser.add_argument('--assets', type=Path, default=ROOT / 'shared/station-icons/public-stations')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    manifest = json.loads(args.manifest.read_text(encoding='utf-8'))
    print(json.dumps({'dryRun': args.dry_run, 'items': enroll(manifest, args.assets, args.dry_run)}, ensure_ascii=False))
