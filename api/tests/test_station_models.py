from sqlalchemy import select
from app.db import SessionLocal
from app.models import Record

API = '/api/v1/public'


def fixture():
    with SessionLocal() as db:
        station = db.scalar(select(Record).where(Record.module == 'stations', Record.slug == 'aicodemirror'))
        station.data = {**station.data, 'modelCount': 999, 'sourceModelIds': ['should-not-transfer'], 'models': ['GPT', 'Claude']}
        source = Record(module='source-pricing', slug=station.slug, name=station.name, status='已发布', data={
            'station': station.slug, 'modelIds': ['gpt-test', 'claude-test', 'gpt-test', ' no-group-test '],
            'headers': ['模型','分组','倍率'], 'dataAsOf': '2026-12-02', 'billingRules': {'private': 'not needed'},
            'rows': [{'cells': ['gpt-test','normal','1x']}, {'cells': ['gpt-test','discount','0x']}, {'cells': ['claude-test','normal','2x']}],
        })
        db.add(source);db.commit()
        return station.id, source.id


def test_exact_counts_ignore_groups_and_tags_and_lazy_catalog_is_paginated(client):
    sid, source_id = fixture()
    listing = client.get(API + '/stations/?page_size=100').json()['items']
    station = next(s for s in listing if s['id']==sid)
    assert station['modelCount']==3
    assert station['sourceModelCount']==3
    assert 'sourceModelIds' not in station
    assert client.get(API+'/stations/aicodemirror/').json()['modelCount']==3
    page = client.get(API+'/stations/aicodemirror/models/?page_size=2').json()
    assert page['known'] and page['total']==3 and page['modelCount']==3
    assert [r['id'] for r in page['items']]==['gpt-test','claude-test']
    page = client.get(API+'/stations/aicodemirror/models/?page_size=2&page=2').json()
    assert [r['id'] for r in page['items']]==['no-group-test']
    assert client.get(API+'/stations/aicodemirror/models/?q=CLAUDE').json()['items']==[{'id':'claude-test'}]
    assert client.get(API+'/stations/aicodemirror/models/?q=absent').json()['total']==0
    summary = client.get(API+'/pricing/?summary=true').json()
    source = next(r for r in summary['source'] if r['station']=='aicodemirror')
    assert source['rows']==[] and source['minimumRate']==0 and source['modelCount']==3
    assert 'modelIds' not in source and 'billingRules' not in source
    full = next(r for r in client.get(API+'/pricing/').json()['source'] if r['station']=='aicodemirror')
    assert len(full['rows'])==3
    with SessionLocal() as db:
        row=db.get(Record,source_id);row.status='草稿';db.commit()
    assert client.get(API+'/stations/aicodemirror/models/').json()['known'] is False
    assert client.get(API+'/stations/aicodemirror/').json()['sourcePricing'] is None
    assert next(s for s in client.get(API+'/stations/?page_size=100').json()['items'] if s['id']==sid)['modelCount'] is None
    with SessionLocal() as db:
        db.get(Record,sid).status='已隐藏';db.commit()
    assert client.get(API+'/stations/aicodemirror/models/').status_code==404


def test_legacy_catalog_counts_distinct_model_ids_and_empty_is_unknown(client):
    _, source_id = fixture()
    with SessionLocal() as db:
        row=db.get(Record,source_id);row.data={k:v for k,v in row.data.items() if k!='modelIds'};db.commit()
    assert client.get(API+'/stations/aicodemirror/models/').json()['modelCount']==2
    with SessionLocal() as db:
        row=db.get(Record,source_id);row.data={**row.data,'rows':[]};db.commit()
    page=client.get(API+'/stations/aicodemirror/models/').json()
    assert not page['known'] and page['modelCount'] is None and page['items']==[]
    assert client.get(API+'/stations/aicodemirror/models/?page_size=101').status_code==422
