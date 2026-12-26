"""Explicit, repeatable directory enrollment; never runs during application startup.

Run with the API environment loaded. Existing operator data and sessions survive.
Credentials come from an existing encrypted account or a private, one-use JSON file.
"""
import argparse
import hashlib
import json
import shutil
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'api'))

from sqlalchemy import select
from app.cache import enqueue_invalidation
from app.config import settings
from app.db import SessionLocal
from app.localization import sync_record
from app.models import Record, User, now
from app.station_source_auth import account_client, load_auth, save_auth, validate_account
from app.station_sources import validate_task


def host(value):
    return (urlparse(value).hostname or '').lower().removeprefix('www.')


def enroll(manifest, credentials, assets, access_blocks=None):
    results = []
    access_blocks = access_blocks or {}
    with SessionLocal() as db:
        owner = db.scalar(select(User).where(User.role_id == 'super', User.enabled.is_(True)))
        if not owner: raise ValueError('需要启用的超级管理员账号')
        existing = list(db.scalars(select(Record).where(Record.module == 'stations')))
        for index, item in enumerate(manifest):
            station = next((r for r in existing if r.slug == item['slug'] or host(r.data.get('domain', '')) == host(item['domain'])), None)
            created = station is None
            if created:
                station = Record(id='station-' + item['slug'], module='stations', slug=item['slug'], name=item['name'], owner_id=owner.id, status='已收录')
                db.add(station)
                station.data = dict(name=item['name'], slug=item['slug'], domain=item['domain'], registerUrl=item['registerUrl'],
                                    summary=item['summary'], logo=item['logo'], models=item.get('models', []),
                                    category='newly-listed', categories=['newly-listed'], kind='商业站', payments=item.get('payments', []),
                                    invoice=item.get('invoice', '未确认'), refund=item.get('refund', '未确认'), minRecharge='', promo='', tags=[],
                                    sourceInvoice=item.get('sourceInvoice', '未确认'), sourceRefund=item.get('sourceRefund', '未确认'),
                                    listedAt=item['sourceDate'], serviceStatus='待核验', noticeDisplay='开启',
                                    seoTitle=item['name'] + ' API 中转站：模型接入与公告', seoDescription=item['summary'],
                                    source=item['domain'], sourceDate=item['sourceDate'], status='已收录',
                                    _catalogReference=item['referenceUrl'], _catalogEnrollment='20261201')
                existing.append(station)
            elif item.get('previousSummaryHash') == hashlib.sha256(station.data.get('summary', '').encode()).hexdigest() and 'summary' not in station.data.get('_manualFields', []):
                station.data = {**station.data, 'summary': item['summary']}
            if created or not station.data.get('logo'):
                asset = assets / Path(item['logo']).name
                if not asset.is_file(): raise ValueError('缺少已校验图标：' + item['slug'])
                dest = Path(settings().storage_dir) / 'uploads' / asset.name
                dest.parent.mkdir(parents=True, exist_ok=True)
                if not dest.exists(): shutil.copyfile(asset, dest)
                station.data = {**station.data, 'logo': item['logo']}
            db.flush()
            title = station.data.get('seoTitle', '')
            dictionary = {item['summary']: item['englishSummary'], item['name']: item.get('englishName', item['name']),
                          title: item.get('englishName', item['name']) + ' API provider: models and announcements'}
            sync_record(db, station, dictionary)
            result = {'slug': station.slug, 'name': station.name, 'created': created}
            adapter = item.get('loginAdapter')
            account = db.scalar(select(Record).where(Record.module == 'station-source-accounts', Record.data['station'].as_string() == station.id,
                                                    Record.data['baseUrl'].as_string() == item['sourceConsole'])) if adapter else None
            if adapter and not account:
                values = dict(name=station.name + ' 采集账号', station=station.id, baseUrl=item['sourceConsole'], adapter=adapter,
                              account=credentials['account'], connection='直连', status='启用')
                auth = validate_account(db, values, {'password': credentials['password']})
                if item['slug'] in access_blocks:
                    auth['blocked'] = True
                    values.update(authState='需要处理', lastAuthError=access_blocks[item['slug']])
                account = Record(id='source-account-' + station.slug, module='station-source-accounts', name=values['name'], owner_id=owner.id, status='启用', data=values)
                db.add(account); db.flush(); save_auth(db, account, auth)
            if account: result['accountId'] = account.id
            # Preserve existing site configurations, including their sources and schedules.
            task = db.scalar(select(Record).where(Record.module == 'station-sync-tasks', Record.data['station'].as_string() == station.id))
            if not task and adapter:
                source_adapter = 'Sub2API' if adapter == 'Sub2API' else 'OpenOx' if adapter == 'OpenOx' else 'AuraLink 公告' if adapter == 'AuraLink' else 'New API 公开接口'
                datasets = ['站点公告'] if adapter == 'OpenOx' else ['站点公告', '渠道状态']
                status_adapter = ('Sub2API 聚合监控' if item.get('monitorMode') == 'v2' else 'Sub2API 渠道监控') if adapter == 'Sub2API' else 'AuraLink 服务监控' if adapter == 'AuraLink' else 'New API 公开监测'
                values = dict(name=station.name + ' 公告与渠道采集', station=station.id, sourceBaseUrl=item['sourceConsole'], sourceAdapter=source_adapter,
                              sourceAccount=account.id, connection='直连', datasets=datasets, noticePolicy='自动发布', statusAdapter=status_adapter,
                              schedule='每日定时', dailyTime=f'{6 + index // 30:02d}:{index % 30 * 2:02d}', interval=1440, status='启用')
                validate_task(db, values)
                task = Record(id='source-task-' + station.slug, module='station-sync-tasks', name=values['name'], owner_id=owner.id, status='启用', data=values)
                db.add(task)
            if task: result['taskId'] = task.id
            enqueue_invalidation(db, 'stations', station.slug)
            results.append(result)
        db.commit()
    return results


def authenticate(result):
    if not result.get('accountId'): return {**result, 'login': '保留现有采集配置'}
    remote = account_client(result['accountId'])
    paths = {'Sub2API': '/api/v1/announcements', 'New API': '/api/user/self', 'Yomi API': '/api/notice',
             'AuraLink': '/customer-api/session', 'OpenOx': '/api/announcements'}
    try:
        remote.get(paths[remote.adapter])
        result['login'] = '已登录'
    except Exception as exc:
        from app.testing import safe_error
        result.update(login='未接通', error=safe_error(exc))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', type=Path, default=ROOT / 'shared/station-enrollment-20261201.json')
    parser.add_argument('--assets', type=Path, default=ROOT / 'shared/station-icons')
    auth = parser.add_mutually_exclusive_group(required=True)
    auth.add_argument('--credentials-file', type=Path, help='private, one-use JSON; deleted after loading')
    auth.add_argument('--credentials-from-account', help='reuse an existing encrypted collection credential')
    parser.add_argument('--login', action='store_true')
    parser.add_argument('--access-blocks', type=Path, help='carry known credential/challenge failures to a new deployment without repeating login')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.credentials_file:
        try: credentials = json.loads(args.credentials_file.read_text(encoding='utf-8'))
        finally: args.credentials_file.unlink(missing_ok=True)
    else:
        with SessionLocal() as db:
            row = db.get(Record, args.credentials_from_account)
            if not row or row.module != 'station-source-accounts': raise ValueError('采集账号不存在')
            auth = load_auth(db, row)
            credentials = {key: auth[key] for key in ['account', 'password']}
    blocks = json.loads(args.access_blocks.read_text(encoding='utf-8')) if args.access_blocks else {}
    rows = enroll(json.loads(args.manifest.read_text(encoding='utf-8')), credentials, args.assets, blocks)
    credentials.clear()
    if args.login:
        for i, row in enumerate(rows):
            rows[i] = authenticate(row)
            print(json.dumps(rows[i], ensure_ascii=False), flush=True)
            if args.output: args.output.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding='utf-8')
    else:
        print(json.dumps(rows, ensure_ascii=False, indent=2))
    if args.output: args.output.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding='utf-8')


if __name__ == '__main__': main()
