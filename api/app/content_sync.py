"""Move website content to a local SQLite preview without production identities or jobs."""
import argparse
import gzip
import hashlib
import json
import sqlite3
from collections import Counter
from contextlib import closing
from datetime import datetime
from pathlib import Path

from sqlalchemy import select, func

from app.db import SessionLocal, engine
from app.models import Execution, PageRedirect, Record, Report, now

MODULES = {
    'stations', 'categories', 'models', 'model-directory', 'model-packages',
    'source-pricing', 'pricing', 'station-notices', 'free-resources', 'page-content',
    'articles', 'seo', 'translations', 'resources', 'coding-plans', 'model-suggestions',
    'site-announcement', 'campaigns', 'placements', 'test-prompts', 'candy-questions',
    'points-rules', 'rewards', 'settings', 'station-source-findings',
}
PRIVATE_KEYS = {'password', 'secret', 'apiKey', 'api_key', 'encrypted_secret', '_seed',
                'access_token', 'refresh_token', 'managementToken', 'csrf', 'share_token'}


def scrub(value):
    if isinstance(value, dict):
        return {k: scrub(v) for k, v in value.items() if k not in PRIVATE_KEYS}
    if isinstance(value, list):
        return [scrub(v) for v in value]
    return value


def export_content(path):
    path = Path(path)
    if path.exists():
        raise ValueError('Snapshot already exists')
    path.parent.mkdir(parents=True, exist_ok=True)
    with engine.connect().execution_options(isolation_level='REPEATABLE READ' if engine.dialect.name == 'postgresql' else 'SERIALIZABLE') as connection:
        with connection.begin():
            if engine.dialect.name == 'postgresql':
                connection.exec_driver_sql('SET TRANSACTION READ ONLY')
            with SessionLocal(bind=connection) as db:
                records = []
                for row in db.scalars(select(Record).where(Record.module.in_(MODULES)).order_by(Record.module, Record.id)):
                    data = scrub(row.data)
                    if row.module == 'campaigns':
                        fields = {'name', 'description', 'body', 'creative', 'target', 'start', 'end',
                                  'stationId', 'placement', 'paused', 'status'}
                        data = {k: v for k, v in data.items() if k in fields}
                    records.append(dict(id=row.id, module=row.module, name=row.name, slug=row.slug,
                        status=row.status, data=data, version=row.version,
                        created_at=row.created_at.isoformat(), updated_at=row.updated_at.isoformat()))
                reports = []
                for row in db.scalars(select(Report).where(Report.status == '已通过', Report.visibility == '公开可见')):
                    reports.append(dict(id=row.id, execution_id=row.execution_id, station_id=row.station_id,
                        model=row.model, test_type=row.test_type, status=row.status, visibility=row.visibility,
                        score=row.score, evidence=scrub({k: v for k, v in row.evidence.items() if not k.startswith('_')}),
                        created_at=row.created_at.isoformat()))
                redirects = [{column.name: getattr(row, column.name) for column in PageRedirect.__table__.c}
                             for row in db.scalars(select(PageRedirect))]
                payload = dict(format='kugni-local-content-v1', exportedAt=now().isoformat(),
                               modules=sorted(MODULES), records=records, reports=reports, redirects=redirects)
    with gzip.open(path, 'wt', encoding='utf-8') as stream:
        json.dump(payload, stream, ensure_ascii=False, default=lambda v: v.isoformat() if isinstance(v, datetime) else str(v))
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    path.with_suffix(path.suffix + '.sha256').write_text(digest + '\n', encoding='ascii')
    return dict(sha256=digest, modules=dict(Counter(r['module'] for r in records)), reports=len(reports), redirects=len(redirects))


def import_content(path, digest, backup):
    if engine.dialect.name != 'sqlite':
        raise ValueError('Content import is restricted to local SQLite')
    path, backup = Path(path), Path(backup)
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError('Snapshot digest mismatch')
    with gzip.open(path, 'rt', encoding='utf-8') as stream:
        payload = json.load(stream)
    if payload.get('format') != 'kugni-local-content-v1' or set(payload['modules']) != MODULES:
        raise ValueError('Unexpected content snapshot')
    rows = payload['records']
    if any(r['module'] not in MODULES or not isinstance(r['data'], dict) for r in rows):
        raise ValueError('Unexpected module in snapshot')
    if len({r['id'] for r in rows}) != len(rows):
        raise ValueError('Duplicate snapshot identities')
    backup.parent.mkdir(parents=True, exist_ok=True)
    if backup.exists():
        raise ValueError('Backup already exists; preserved')
    with engine.connect() as connection, closing(sqlite3.connect(backup)) as target:
        connection.connection.driver_connection.backup(target)
    with SessionLocal() as db:
        if db.scalar(select(func.count()).select_from(Execution).where(Execution.status.in_(['queued', 'running']))):
            raise ValueError('Wait for local model tests to finish')
        ids = {r['id'] for r in rows}
        identities = {(r['module'], r['slug']) for r in rows if r['slug']}
        model_controls = {r.data.get('modelId'): {k: r.data[k] for k in ['lifecycle', 'comparisonVisibility'] if k in r.data}
            for r in db.scalars(select(Record).where(Record.module == 'model-directory'))}
        archived = 0
        for row in db.scalars(select(Record).where(Record.module.in_(MODULES))):
            if row.id not in ids and (row.module, row.slug) in identities:
                row.data = {**row.data, '_localSyncOriginalSlug': row.slug}
                row.slug = None
            if row.id not in ids and row.status in ['已收录', '已发布', '启用']:
                row.status = '已隐藏'
                row.data = {**row.data, '_localSyncArchived': True}
                archived += 1
        db.flush()
        for item in rows:
            row = db.get(Record, item['id'])
            if row and row.module != item['module']:
                raise ValueError('Local identity belongs to a different module')
            if not row:
                row = Record(id=item['id'], module=item['module'], name=item['name'], data={})
                db.add(row)
            # These local feature settings have not been deployed to the server yet.
            controls = model_controls.get(item['data'].get('modelId'), {}) if row.module == 'model-directory' else {}
            row.name, row.slug, row.status = item['name'], item['slug'], item['status']
            row.data, row.version = {**item['data'], **controls}, item['version']
            row.created_at = datetime.fromisoformat(item['created_at'])
            row.updated_at = datetime.fromisoformat(item['updated_at'])
        db.flush()
        report_ids = {r['id'] for r in payload['reports']}
        for row in db.scalars(select(Report).where(Report.status == '已通过', Report.visibility == '公开可见')):
            if row.id not in report_ids:
                row.visibility = '内部可见'
        executions = {}
        for item in payload['reports']:
            executions.setdefault(item['execution_id'], []).append(item)
        for identity, reports in executions.items():
            if not db.get(Execution, identity):
                dates = [datetime.fromisoformat(r['created_at']) for r in reports]
                db.add(Execution(id=identity, name='服务器公开检测报告快照', status='completed',
                    targets=[], settings={'_localContentSync': True}, total=len(reports), completed=len(reports),
                    created_at=min(dates), finished_at=max(dates)))
        db.flush()
        for item in payload['reports']:
            row = db.get(Report, item['id'])
            if not row:
                row = Report(id=item['id'])
                db.add(row)
            for key, value in item.items():
                setattr(row, key, datetime.fromisoformat(value) if key == 'created_at' else value)
            if row.station_id and not db.get(Record, row.station_id):
                row.station_id = None
        for item in payload['redirects']:
            row = db.get(PageRedirect, item['path'])
            if not row:
                row = PageRedirect(path=item['path'])
                db.add(row)
            for key, value in item.items():
                setattr(row, key, datetime.fromisoformat(value) if key.endswith('_at') and value else value)
        from app.cache import enqueue_invalidation
        for module in MODULES:
            enqueue_invalidation(db, module)
        db.add(Record(module='system', name='本地网站资料同步', status='启用',
                      data={'sha256': digest, 'exportedAt': payload['exportedAt'], 'importedAt': now().isoformat(),
                            'records': len(rows), 'reports': len(report_ids)}))
        db.commit()
    return dict(records=len(rows), modules=dict(Counter(r['module'] for r in rows)), reports=len(report_ids),
                archivedLocalRecords=archived, backup=str(backup), exportedAt=payload['exportedAt'])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['export', 'import'])
    parser.add_argument('path')
    parser.add_argument('--sha256')
    parser.add_argument('--backup')
    args = parser.parse_args()
    result = export_content(args.path) if args.action == 'export' else import_content(args.path, args.sha256, args.backup)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()
