"""Invoked over authenticated SSH stdin by connect-station-sessions.py."""
import json
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Credential, Record, User, now
from app.station_session_import import import_session
from app.station_sources import queue_sync

SLUGS = ['yomi-api', 'sidrune', 'hajimi', 'beiluo-api', 'hubway']


def accounts(db):
    result = {}
    for slug in SLUGS:
        station = db.scalar(select(Record).where(Record.module == 'stations', Record.slug == slug))
        rows = list(db.scalars(select(Record).where(Record.module == 'station-source-accounts',
                                                   Record.data['station'].as_string() == station.id))) if station else []
        if len(rows) == 1 and rows[0].status == '启用':
            result[slug] = rows[0]
    return result


def execute(payload):
    if payload.get('mode') == 'inspect':
        with SessionLocal() as db:
            return {slug: {'id': row.id, 'version': row.version, 'baseUrl': row.data['baseUrl'],
                           'adapter': row.data['adapter'], 'authState': row.data.get('authState')}
                    for slug, row in accounts(db).items()}
    if payload.get('mode') != 'apply' or not isinstance(payload.get('packets'), dict):
        raise ValueError('无效导入请求')
    results = []
    for slug, packet in payload['packets'].items():
        if slug not in SLUGS:
            raise ValueError('非本次授权站点')
        result = {'slug': slug, 'verified': False, 'jobs': []}
        try:
            with SessionLocal() as db:
                row = accounts(db).get(slug)
                if not row or packet['accountId'] != row.id:
                    raise HTTPException(409, '账号不匹配')
                # Preserve only encrypted pre-import state for recovery.
                folder = Path('/srv/storage/audits/account-reconnect-20261213')
                folder.mkdir(parents=True, exist_ok=True, mode=0o700)
                backup = folder / (slug + '-before-' + now().strftime('%Y%m%dT%H%M%S%f') + '.json')
                credential = db.get(Credential, row.id)
                with backup.open('x', encoding='utf-8') as stream:
                    backup.chmod(0o600)
                    json.dump({'id': row.id, 'data': row.data, 'version': row.version,
                               'encryptedSecret': credential.encrypted_secret if credential else None}, stream)
                result.update(import_session(db, row.id, packet['version'], packet['baseUrl'], packet['session'],
                                             allow_identity_update=payload.get('allowIdentityUpdate') is True))
                db.commit()
                station_id, account_id = row.data['station'], row.id
            with SessionLocal() as db:
                tasks = list(db.scalars(select(Record).where(Record.module == 'station-sync-tasks', Record.status == '启用',
                                        Record.data['station'].as_string() == station_id,
                                        Record.data['sourceAccount'].as_string() == account_id)))
                for task in tasks:
                    try:
                        job = queue_sync(db, task, db.get(User, 'admin-root'))
                        db.commit()
                        result['jobs'].append(job.id)
                    except Exception:
                        db.rollback()
                        result.setdefault('queueErrors', []).append('任务未能入队，请检查采集任务记录')
        except HTTPException as exc:
            # Only locally authored import errors reach this branch.
            result['error'] = exc.detail
        except Exception:
            result['error'] = '导入失败，未返回远端响应或凭证；请检查配置'
        results.append(result)
    return results
