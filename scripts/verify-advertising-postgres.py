"""Server-only SQL smoke test in a rolled-back schema, never public tables."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path.cwd()))

from datetime import timedelta
from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from starlette.requests import Request
from app.db import Base, engine
from app.models import AdTrafficEvent, Record, Role, User, uid
from app.catalog import CATALOG
from app import advertising_service as policy
from app.advertising import record_event, statistics, workspace, calendar, deployment_plan

if engine.dialect.name != 'postgresql': raise SystemExit('Run only against the server PostgreSQL connection.')
schema = 'kugni_ad_verify_' + uid()[:12]
with engine.connect() as connection:
    transaction = connection.begin()
    try:
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
        connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
        Base.metadata.create_all(connection)
        with Session(bind=connection, join_transaction_mode='create_savepoint') as db:
            db.add(Role(id='ad-test-role', code='ad-test-role', name='isolated', permissions=[p['code'] for p in CATALOG['permissions'] if p['code'].startswith('platform.')]))
            db.flush()
            user = User(id='ad-test-user', email='ad-verification@example.invalid', name='isolated', role_id='ad-test-role', password_hash='unusable')
            db.add(user); db.flush()
            policy.ensure_placements(db); db.flush()
            today = policy.clock().date()
            values = dict(name='isolated package', placement='full', target='https://example.invalid/?invite=fixture&utm_source=fixture', start=str(today), end=str(today+timedelta(days=7)), paused=False)
            for i in range(2):
                data = policy.validate(db, values)
                db.add(Record(id='ad-test-'+str(i), module='campaigns', owner_id=user.id, name=data['name'], status='投放中', data=data)); db.flush()
            try: policy.validate(db, values)
            except HTTPException as e: assert e.status_code == 409
            else: raise AssertionError('Package capacity not enforced')
            request = Request({'type':'http', 'headers':[(b'user-agent',b'Mozilla/5.0')], 'client':('127.0.0.1',1234)})
            for _ in range(2): record_event(db,request,'ad-test-0','sponsor','impression','/stations/categories/enterprise/','ad-verification-visit','ad-verification-visitor')
            db.flush()
            assert len(list(db.scalars(select(AdTrafficEvent)))) == 1
            assert workspace(user=user,db=db)['summary']['在投'] == 2
            assert len(calendar(month=str(today)[:7],user=user,db=db)['days']) >= 28
            report = statistics(start=str(today),end=str(today+timedelta(days=1)),id='',position='',traffic='all',export=False,user=user,db=db)
            assert report['impressions'] == 1 and report['clicks'] == 0
            assert len(policy.public_config(db)['sponsor']) == 2
            renewal = Record(id='ad-test-renewal', module='orders', owner_id=user.id, name='isolated renewal', status='已支付', data=dict(campaignId='ad-test-0', renewedFrom='ad-test-previous-order', start=str(today+timedelta(days=7)), end=str(today+timedelta(days=14))))
            db.add(renewal);db.flush()
            campaign, extended, token = deployment_plan(db, renewal)
            assert campaign.id == 'ad-test-0' and extended['start'] == str(today) and extended['end'] == str(today+timedelta(days=14)) and token
            db.rollback()
        print('PostgreSQL advertising: package locking, JSON queries, calendar, statistics, event deduplication passed; isolated transaction rolled back.')
    finally:
        transaction.rollback()
