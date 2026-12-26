import pytest
from fastapi import HTTPException
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Record,Credential
from app.security import decrypt
from app.source_probe_keys import provision,provision_sub2


def test_empty_balance_never_creates_a_remote_token(monkeypatch):
    calls=[]
    class Remote:
        def get(self,path):calls.append(path);return {'quota':0}
    monkeypatch.setattr('app.source_probe_keys.account_client',lambda _:Remote())
    with SessionLocal()as db:
        station=db.scalar(select(Record).where(Record.module=='stations'))
        account=Record(id='probe-empty',module='station-source-accounts',name='Empty',status='启用',data={'adapter':'New API','station':station.id,'baseUrl':'https://example.com'})
        with pytest.raises(HTTPException,match='余额'):provision(db,account)
        assert calls==['/api/user/self']


def test_existing_dedicated_sub2_token_is_reused_and_encrypted(monkeypatch):
    class Remote:
        def get(self,path):
            if path=='/api/v1/auth/me':return {'balance':1}
            if path=='/api/v1/groups/available':return [{'id':7,'name':'gpt-plus','platform':'openai'}]
            if path.startswith('/api/v1/keys'):return {'items':[{'id':42,'name':self.name,'key':'sk-private-probe-value','status':'active'}]}
            raise AssertionError(path)
        def request_raw(self,*args):raise AssertionError('A reusable token must not be recreated')
    remote=Remote()
    monkeypatch.setattr('app.source_probe_keys.account_client',lambda _:remote)
    monkeypatch.setattr('app.source_probe_keys.discover_models',lambda db,key:[])
    with SessionLocal()as db:
        station=db.scalar(select(Record).where(Record.module=='stations'))
        remote.name='KUGNI-PROBE-'+station.id[:16]
        account=Record(id='source-probe-test',module='station-source-accounts',name='Existing',owner_id='admin-root',status='启用',data={'adapter':'Sub2API','station':station.id,'baseUrl':'https://example.com'})
        key=provision_sub2(db,account);db.flush()
        assert key.data['sourceAccountId']==account.id
        credential=db.get(Credential,key.id)
        assert decrypt(credential.encrypted_secret)=='sk-private-probe-value'
        assert 'private'not in str(key.data) and 'private'not in credential.fingerprint
