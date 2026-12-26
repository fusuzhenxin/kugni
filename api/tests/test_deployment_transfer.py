import gzip
import json
import runpy
from pathlib import Path

import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker

from app import database_transfer as transfer
from app.db import Base, SessionLocal
from app.models import Credential, Record, User
from app.security import encrypt, decrypt
from .conftest import login


def exported(tmp_path):
    with SessionLocal() as db:
        db.add(Record(id='transfer-key',module='test-keys',name='迁移凭证',status='启用'))
        db.add(Record(id='transfer-schedule',module='station-sync-tasks',name='元数据任务',status='启用',data={'schedule':'每日定时','dailyTime':'04:00'}))
        db.add(Record(id='transfer-mail',module='mail-outbox',name='迁移前待发送',status='待发送'))
        db.flush()
        db.add(Credential(id='transfer-key',encrypted_secret=encrypt('transfer-fixture-key'),fingerprint='fixture'))
        db.get(User,'local-reviewer').invited_by='local-publisher'
        db.commit()
    path=tmp_path/'business.jsonl.gz'
    counts=transfer.export_data(path)
    assert 'sessions' not in counts
    return path,counts


def target(monkeypatch,tmp_path):
    engine=create_engine('sqlite:///'+str(tmp_path/'target.db'))
    Base.metadata.create_all(engine)
    factory=sessionmaker(engine,expire_on_commit=False)
    monkeypatch.setattr(transfer,'SessionLocal',factory)
    return engine,factory


def test_transfer_preserves_credentials_relations_and_pauses_old_jobs(client,tmp_path,monkeypatch):
    login(client)
    path,counts=exported(tmp_path)
    engine,factory=target(monkeypatch,tmp_path)
    try:
        imported=transfer.import_data(path)
        assert imported['counts']==counts
        with factory() as db:
            assert decrypt(db.get(Credential,'transfer-key').encrypted_secret)=='transfer-fixture-key'
            assert db.get(User,'local-reviewer').invited_by=='local-publisher'
            assert db.get(User,'local-reviewer').enabled is False
            assert db.get(Record,'transfer-schedule').status=='停用'
            assert db.get(Record,'transfer-mail').status=='已暂停'
        assert transfer.import_data(path)=={'alreadyImported':True}
        assert transfer.resume_metadata()['resumedMetadataTasks']>=1
        with factory() as db:
            task=db.get(Record,'transfer-schedule')
            assert task.status=='启用' and task.data['_nextRun']
            assert db.get(Record,'transfer-mail').status=='已暂停'
    finally: engine.dispose()


def test_incomplete_or_wrong_key_export_never_leaves_partial_data(client,tmp_path,monkeypatch):
    path,_=exported(tmp_path)
    with gzip.open(path,'rt',encoding='utf-8') as stream: lines=stream.readlines()
    broken=tmp_path/'incomplete.gz'
    with gzip.open(broken,'wt',encoding='utf-8') as stream: stream.writelines(lines[:-1])
    engine,factory=target(monkeypatch,tmp_path)
    try:
        with pytest.raises(ValueError,match='incomplete'): transfer.import_data(broken)
        with factory() as db: assert db.scalar(select(func.count()).select_from(User))==0
        monkeypatch.setattr(transfer,'key_fingerprint',lambda:'wrong-key')
        with pytest.raises(ValueError,match='encryption key'): transfer.import_data(path)
        with factory() as db: assert db.scalar(select(func.count()).select_from(Record))==0
    finally: engine.dispose()


def test_transfer_rejects_nonempty_database_and_preserves_existing_export(client,tmp_path):
    path,_=exported(tmp_path)
    with pytest.raises(ValueError,match='empty'): transfer.import_data(path)
    original=path.read_bytes()
    with pytest.raises(ValueError,match='exists'): transfer.export_data(path)
    assert path.read_bytes()==original


def test_release_package_excludes_private_runtime_and_server_config(tmp_path):
    script=runpy.run_path(str(Path(__file__).resolve().parents[2]/'scripts/package-release.py'))
    allowed=script['allowed']
    for name in ['api/.env','web/.env.production','production.env','.runtime/server-auth.bin','storage/a.db','web/node_modules/test.js','../secrets.txt','verification/result.json']:
        assert not allowed(name),name
    for name in ['api/app/database_transfer.py','shared/modeltrace-bank.json','web/src/components/admin-app.tsx','compose.yaml']:
        assert allowed(name),name


def test_workspace_navigation_keeps_rbac_and_hides_legacy_from_primary_menus(client):
    login(client)
    modules={m['key']:m for m in client.get('/api/v1/admin/context/').json()['modules']}
    assert modules['fingerprint-baselines']['navHidden'] and modules['fingerprint-baselines']['legacy']
    assert modules['account-sync-runs']['navParent']=='probe-accounts'
    assert modules['translations']['icon']=='languages'
    assert modules['reward-codes']['icon']=='ticket'
    assert modules['reviews']['icon']=='star'
    assert client.get('/api/v1/admin/records/fingerprint-baselines/').status_code==200


def test_production_generator_preserves_key_and_never_overwrites(tmp_path):
    from cryptography.fernet import Fernet
    from dotenv import dotenv_values
    script=runpy.run_path(str(Path(__file__).resolve().parents[2]/'scripts/configure-server.py'))
    source=tmp_path/'source.env'; key=Fernet.generate_key().decode()
    source.write_text('ENCRYPTION_KEY='+key+'\nSMTP_PASSWORD=fixture-mail-code\n',encoding='utf-8')
    output=tmp_path/'production.env'
    script['generate'](output,source,'http://82.158.228.144')
    values=dotenv_values(output)
    assert values['ENCRYPTION_KEY']==key and values['SMTP_PASSWORD']=='fixture-mail-code'
    assert values['COOKIE_SECURE']=='false' and values['ENVIRONMENT']=='preview'
    assert '\\n' not in output.read_text(encoding='utf-8')
    original=output.read_bytes()
    with pytest.raises(SystemExit): script['generate'](output)
    assert output.read_bytes()==original


def test_preview_reset_link_works_before_dns_without_changing_seo(monkeypatch):
    from app.config import settings
    from app.password_reset import deliver_reset
    cfg=settings()
    monkeypatch.setattr(cfg,'environment','preview')
    monkeypatch.setattr(cfg,'browser_origin','http://82.158.228.144')
    monkeypatch.setattr(cfg,'site_url','https://www.kugni.com')
    sent=[]
    monkeypatch.setattr('app.mailer.send_mail',lambda *args:sent.append(args))
    deliver_reset('fixture@example.com','fixture-reset-token')
    assert 'http://82.158.228.144/auth/password-reset/confirm/?token=fixture-reset-token' in sent[0][2]
    assert cfg.site_url=='https://www.kugni.com'
    monkeypatch.setattr(cfg,'environment','production')
    assert cfg.action_origin=='https://www.kugni.com'
