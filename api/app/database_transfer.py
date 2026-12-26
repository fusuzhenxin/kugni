"""Transactional business-data transfer. PostgreSQL is only needed on the server."""
import argparse
import gzip
import hashlib
import json
import os
import sqlite3
import sys
import tempfile
from contextlib import closing
from datetime import date, datetime
from pathlib import Path

from sqlalchemy import Date, DateTime, create_engine, func, select, update

from .config import settings
from .db import Base, SessionLocal, engine
from . import models
from .models import Execution, Record, now

TRANSIENT = {'sessions', 'rate_buckets', 'visitor_sessions'}
SCHEDULED = {'plans', 'probe-accounts', 'station-sync-tasks', 'collection-tasks', 'seo-inspection-tasks'}
TRANSIENT_RECORDS = {'cache-outbox', 'email-codes', 'email-challenges', 'email-changes', 'password-reset', 'password-resets', 'email-change-codes'}


def key_fingerprint():
    return hashlib.sha256(settings().encryption_key.encode()).hexdigest()


def encode(value):
    if isinstance(value, (datetime, date)): return value.isoformat()
    raise TypeError('Unsupported database value')


def export_data(path):
    path = Path(path)
    if path.exists(): raise ValueError('Export already exists; preserved.')
    path.parent.mkdir(parents=True, exist_ok=True)
    with SessionLocal() as db:
        if db.scalar(select(func.count()).select_from(Execution).where(Execution.status.in_(['queued', 'running']))):
            raise ValueError('Wait for queued/running detections before exporting.')
    snapshot_path, source = None, engine
    if engine.dialect.name == 'sqlite':
        handle, name = tempfile.mkstemp(prefix='transfer-snapshot-', suffix='.db', dir=path.parent)
        os.close(handle); snapshot_path = Path(name)
        with engine.connect() as connection, closing(sqlite3.connect(snapshot_path)) as backup:
            connection.connection.driver_connection.backup(backup)
        source = create_engine('sqlite:///' + snapshot_path.as_posix())
    counts, created = {}, False
    try:
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        created = True
        with os.fdopen(descriptor, 'wb') as raw, gzip.open(raw, 'wt', encoding='utf-8') as output, source.connect() as connection:
            output.write(json.dumps({'format': 'kugni-business-v1', 'encryptionKeyFingerprint': key_fingerprint()}) + '\n')
            for table in Base.metadata.sorted_tables:
                if table.name in TRANSIENT: continue
                query = select(table)
                if table.name == 'records': query = query.where(table.c.module.not_in(TRANSIENT_RECORDS))
                count = 0
                for row in connection.execute(query).mappings():
                    output.write(json.dumps({'table': table.name, 'row': dict(row)}, ensure_ascii=False, default=encode) + '\n')
                    count += 1
                counts[table.name] = count
            output.write(json.dumps({'end': True, 'counts': counts}) + '\n')
        path.with_suffix(path.suffix + '.sha256').write_text(hashlib.sha256(path.read_bytes()).hexdigest() + '\n', encoding='ascii')
        return counts
    except BaseException:
        if created: path.unlink(missing_ok=True)
        raise
    finally:
        if snapshot_path:
            source.dispose(); snapshot_path.unlink(missing_ok=True)


def quarantine(table, row):
    row = dict(row)
    if table == 'users' and row['id'] in ['local-publisher', 'local-reviewer']: row['enabled'] = False
    if table == 'executions' and row.get('status') in ['queued', 'running']:
        row.update(status='cancelled', error='部署迁移时停止重放旧执行，请人工核对后重新运行', finished_at=now())
    if table == 'records':
        data = dict(row.get('data') or {})
        if row['module'] in SCHEDULED and row['status'] in ['启用', '已暂停']:
            data['_deploymentOriginalStatus'] = row['status']
            row['status'] = '已暂停' if row['module'] in ['plans', 'probe-accounts'] else '停用'
        if row['module'] == 'mail-outbox' and row['status'] in ['待发送', '重试中']:
            data['_deploymentOriginalStatus'] = row['status']; row['status'] = '已暂停'
        if row['module'].endswith('-runs') and row['status'] in ['排队中', '执行中', '采集中']:
            row['status'], row['slug'] = '失败', None
            data = {k:v for k,v in data.items() if k != '_config'} | {'deploymentNote':'迁移不重放旧排队任务'}
        row['data'] = data
    return row


def import_data(path):
    path = Path(path)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    marker_id = 'deployment-import-' + digest[:32]
    with SessionLocal() as db:
        marker = db.get(Record, marker_id)
        if marker:
            if marker.data.get('encryptionKeyFingerprint') != key_fingerprint(): raise ValueError('The imported database encryption key has changed.')
            return {'alreadyImported': True}
        for table in Base.metadata.sorted_tables:
            if db.scalar(select(func.count()).select_from(table)):
                raise ValueError('Import requires an empty application database; existing data was preserved.')
        counts, expected, user_links = {}, None, []
        with gzip.open(path, 'rt', encoding='utf-8') as stream:
            header = json.loads(next(stream))
            if header.get('format') != 'kugni-business-v1' or header.get('encryptionKeyFingerprint') != key_fingerprint():
                raise ValueError('Export format or encryption key does not match; import cancelled.')
            for line in stream:
                item = json.loads(line)
                if item.get('end'):
                    expected = item['counts']
                    if stream.read().strip(): raise ValueError('Unexpected data after export footer.')
                    break
                name = item.get('table')
                if name not in Base.metadata.tables or name in TRANSIENT: raise ValueError('Unknown export table.')
                table = Base.metadata.tables[name]
                row = item['row']
                if set(row) != set(table.c.keys()): raise ValueError('Export schema does not match the application.')
                for column in table.c:
                    if row[column.name] is not None and isinstance(column.type, DateTime): row[column.name] = datetime.fromisoformat(row[column.name])
                    elif row[column.name] is not None and isinstance(column.type, Date): row[column.name] = date.fromisoformat(row[column.name])
                row = quarantine(name, row)
                if name == 'users' and row.get('invited_by'):
                    user_links.append((row['id'], row['invited_by'])); row['invited_by'] = None
                db.execute(table.insert().values(row))
                counts[name] = counts.get(name, 0) + 1
        if expected is None or any(counts.get(name, 0) != count for name, count in expected.items()) or set(counts) - set(expected):
            raise ValueError('Export is incomplete; database changes rolled back.')
        for user_id, inviter in user_links:
            db.execute(update(models.User).where(models.User.id == user_id).values(invited_by=inviter))
        db.add(Record(id=marker_id, module='system', name='部署数据迁移完成', status='启用', data={'digest': digest, 'encryptionKeyFingerprint': key_fingerprint(), 'counts': expected, 'at': now().isoformat()}))
        db.commit()
    return {'counts': expected, 'sha256': digest}


def resume_metadata():
    from .testing import next_run
    changed = 0
    with SessionLocal() as db:
        for row in db.scalars(select(Record).where(Record.module.in_(['station-sync-tasks', 'collection-tasks', 'seo-inspection-tasks']))):
            original = row.data.get('_deploymentOriginalStatus')
            if not original: continue
            data = dict(row.data); data.pop('_deploymentOriginalStatus', None)
            row.status = original
            if original == '启用': data['_nextRun'] = next_run(data)
            row.data = data; changed += 1
        db.commit()
    return {'resumedMetadataTasks': changed}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['export', 'import', 'initialize', 'resume-metadata'])
    parser.add_argument('path', nargs='?')
    args = parser.parse_args()
    if args.action in ['export', 'import'] and not args.path: parser.error('An export path is required.')
    if args.action == 'export': result = export_data(args.path)
    elif args.action == 'import': result = import_data(args.path)
    elif args.action == 'resume-metadata': result = resume_metadata()
    else:
        result = import_data(settings().deployment_import) if settings().deployment_import else {}
        from .seed import seed_database
        seed_database()
        result = {**result, 'initialized': True}
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    try: main()
    except Exception as exc:
        print('Database transfer failed without committing partial changes: ' + type(exc).__name__, file=sys.stderr)
        raise SystemExit(1)
