import gzip
import hashlib
import json

import pytest
from sqlalchemy import select,func

from app.db import SessionLocal
from app.models import Credential, Execution, PageRedirect, Record, Report, User
from app.content_sync import export_content, import_content


def test_content_sync_preserves_local_identities_and_controls_with_a_backup(client, tmp_path):
    with SessionLocal() as db:
        station = db.scalar(select(Record).where(Record.module == 'stations'))
        station_id = station.id
        db.add_all([
            Record(id='directory-sync', module='model-directory', slug='sync-model', name='Server model', status='已发布',
                   data={'modelId': 'gpt-sync', 'summary': 'server data'}),
            Record(id='sync-secret', module='test-keys', name='Local credential', data={}),
            Execution(id='sync-execution', name='Public result', status='completed'),
            PageRedirect(path='/stations/old/', destination='/stations/new/'),
        ])
        db.flush()
        db.add(Credential(id='sync-secret', encrypted_secret='encrypted-local-only', fingerprint='local'))
        db.add(Report(id='sync-report', execution_id='sync-execution', station_id=station_id, model='gpt-sync',
                      test_type='中转站检测', status='已通过', visibility='公开可见', score=90,
                      evidence={'success': True, 'version': 'suite', 'apiKey': 'not-exported'}))
        db.commit()
        users = db.scalar(select(func.count()).select_from(User))
    snapshot = tmp_path / 'content.gz'
    metadata = export_content(snapshot)
    with gzip.open(snapshot, 'rt', encoding='utf-8') as f:
        data = json.load(f)
    assert 'credentials' not in data and all(r['module'] != 'test-keys' for r in data['records'])
    assert 'apiKey' not in data['reports'][0]['evidence']
    with SessionLocal() as db:
        row = db.get(Record, 'directory-sync')
        row.name = 'Local edit'
        row.data = {**row.data, 'comparisonVisibility': '隐藏'}
        db.add(Record(id='extra-local', module='stations', slug='extra-local', name='Local extra', status='已收录', data={}))
        db.commit()
    backup = tmp_path / 'before.db'
    result = import_content(snapshot, metadata['sha256'], backup)
    assert backup.exists() and result['reports'] == 1 and result['archivedLocalRecords'] == 1
    with SessionLocal() as db:
        assert db.get(Record, 'directory-sync').name == 'Server model'
        assert db.get(Record, 'directory-sync').data['comparisonVisibility'] == '隐藏'
        assert db.get(Record, 'extra-local').status == '已隐藏'
        assert db.get(Credential, 'sync-secret').encrypted_secret == 'encrypted-local-only'
        assert db.scalar(select(func.count()).select_from(User)) == users
        assert db.get(Report, 'sync-report').score == 90
        assert db.get(PageRedirect, '/stations/old/').destination == '/stations/new/'


def test_content_import_fails_before_changes_for_digest_or_schema_errors(client, tmp_path):
    snapshot = tmp_path / 'content.gz'
    result = export_content(snapshot)
    with pytest.raises(ValueError, match='digest'):
        import_content(snapshot, 'wrong', tmp_path / 'unused.db')
    assert not (tmp_path / 'unused.db').exists()
    with gzip.open(snapshot, 'rt', encoding='utf-8') as f:
        data = json.load(f)
    data['records'].append(dict(id='forbidden', module='station-source-accounts', data={}))
    with gzip.open(snapshot, 'wt', encoding='utf-8') as f:
        json.dump(data, f)
    with pytest.raises(ValueError, match='module'):
        import_content(snapshot, hashlib.sha256(snapshot.read_bytes()).hexdigest(), tmp_path / 'unused.db')
