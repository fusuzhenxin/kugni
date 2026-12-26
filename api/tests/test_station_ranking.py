from datetime import timedelta

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Execution, Record, Report, now
from app.station_ranking import rankings, order_key, VERSION


def fixtures():
    with SessionLocal() as db:
        stations = list(db.scalars(select(Record).where(Record.module == 'stations').limit(3)))
        for index, station in enumerate(stations):
            station.data = {**station.data, 'rank': index+1, 'models': ['GPT', 'Claude'], 'sourceUptime':100, 'sourceLatency':1}
        job = Execution(name='Ranking evidence', settings={}, targets=[])
        db.add(job); db.flush(); identity = job.id
        db.commit()
        return [r.id for r in stations], identity


def report(db, job, station, score=90, model='gpt-a', **kwargs):
    evidence = dict(version=VERSION, complete=True, counted=10, success=True, requestCount=10, successCount=10, ttftMs=1000)
    evidence.update(kwargs.pop('evidence', {}))
    row = Report(execution_id=job, station_id=station, model=model, test_type=kwargs.pop('kind','中转站检测'), score=score,
                 status=kwargs.pop('status','已通过'), visibility=kwargs.pop('visibility','公开可见'), evidence=evidence, **kwargs)
    db.add(row)
    return row


def test_composite_uses_real_counts_medians_and_global_order_before_pagination(client):
    ids, job = fixtures()
    with SessionLocal() as db:
        report(db, job, ids[0], score=100, evidence={'successCount':5,'ttftMs':9000})
        report(db, job, ids[1], score=90)
        db.commit()
    data = client.get('/api/v1/public/stations/?page_size=1').json()
    assert data['items'][0]['id'] == ids[1]  # 85 vs 67, regardless of manual rank.
    r = data['items'][0]['ranking']
    assert r['composite'] == 85 and r['availability'] == 100 and r['latencyMs'] == 1000
    assert r['scoreCount'] == 1 and r['requestCount'] == 10 and r['latencyCount'] == 1
    second = client.get('/api/v1/public/stations/?page_size=1&page=2').json()['items'][0]
    assert second['id'] == ids[0] and second['ranking']['composite'] == 67
    with SessionLocal() as db:
        report(db, job, ids[1], score=10, evidence={'successCount':0,'ttftMs':1})
        report(db, job, ids[1], score=80, evidence={'requestCount':2,'successCount':2,'ttftMs':0})
        db.commit()
        r = rankings(db, [ids[1]])[ids[1]]
        assert r['testScore'] == 80
        assert r['availability'] == pytest.approx(12/22*100,abs=.0001)
        assert r['latencyMs'] == 500  # failed request's fake TTFT is ignored.


def test_model_filters_use_matching_scores_and_never_borrow_another_version(client):
    ids, job = fixtures()
    with SessionLocal() as db:
        report(db,job,ids[0],99,model='gpt-a',evidence={'ttftMs':10000,'successCount':1})
        report(db,job,ids[0],10,model='gpt-b')
        report(db,job,ids[1],80,model='gpt-a')
        report(db,job,ids[1],100,model='claude-a')
        report(db,job,ids[2],100,model='gpt-a-turbo')
        db.commit()
    rows=client.get('/api/v1/public/stations/?model=gpt-a&page_size=100').json()['items']
    assert [r['id'] for r in rows] == [ids[0],ids[1]]  # model score overrides composite
    family=client.get('/api/v1/public/stations/?model=GPT&page_size=100').json()['items']
    assert [r['id'] for r in family[:3]] == [ids[2],ids[1],ids[0]]
    assert family[0]['ranking']['byFamily']['GPT']['testScore'] == 100
    assert client.get('/api/v1/public/stations/?model=gpt-a-turb&page_size=100').json()['total'] == 0
    assert client.get('/api/v1/public/stations/?model=gpt-a&sort=latency&page_size=100').json()['items'][0]['id'] == ids[1]


def test_privacy_freshness_versions_and_test_types_do_not_pollute_rankings(client):
    ids, job=fixtures()
    at=now()
    with SessionLocal() as db:
        report(db,job,ids[0],40,evidence={'samples':[{'secret':'DO-NOT-PUBLISH'}]})
        for args in [dict(kind='糖果测试'),dict(kind='模型指纹'),dict(kind='鹈鹕测试'),dict(status='待审核'),
                     dict(visibility='内部可见'),dict(created_at=at-timedelta(days=31)),dict(created_at=at+timedelta(days=1)),
                     dict(evidence={'manual':True}),dict(evidence={'cancelled':True}),dict(evidence={'version':'other-suite'})]:
            report(db,job,ids[0],100,**args)
        db.commit()
    response=client.get('/api/v1/public/stations/?page_size=100')
    item=next(r for r in response.json()['items'] if r['id']==ids[0])
    assert item['ranking']['testScore']==40 and item['ranking']['scoreCount']==1
    assert item['ranking']['requestCount']==10
    assert 'DO-NOT-PUBLISH' not in response.text and 'samples' not in item['ranking']


def test_partial_failures_count_for_availability_but_not_quality_and_missing_data_stays_null(client):
    ids, job=fixtures()
    with SessionLocal() as db:
        report(db,job,ids[0],90)
        report(db,job,ids[0],100,evidence={'complete':False,'success':False,'requestCount':1,'successCount':0,'ttftMs':None})
        report(db,job,ids[1],99,evidence={'ttftMs':None})
        report(db,job,ids[2],100,evidence={'requestCount':-1,'successCount':999,'ttftMs':-1})
        db.commit()
        data=rankings(db,ids)
        assert data[ids[0]]['testScore']==90 and data[ids[0]]['scoreCount']==1
        assert data[ids[0]]['availability']==pytest.approx(10/11*100,abs=.0001)
        assert data[ids[1]]['composite'] is None and data[ids[1]]['testScore']==99
        assert data[ids[2]]['availability'] is None and data[ids[2]]['latencyMs'] is None
    rows=client.get('/api/v1/public/stations/?page_size=100').json()['items']
    assert rows[0]['id']==ids[0]  # incomplete metrics never displace complete rankings
    pending=next(r for r in rows if r['ranking']['reportCount']==0)
    assert pending['ranking']['testScore'] is None and pending['ranking']['composite'] is None


def test_new_reports_review_and_removal_recalculate_without_manual_reordering(client):
    ids,job=fixtures()
    with SessionLocal() as db:
        report(db,job,ids[0],50)
        hidden=report(db,job,ids[1],100,status='待审核')
        db.flush(); identity=hidden.id; db.commit()
    assert client.get('/api/v1/public/stations/').json()['items'][0]['id']==ids[0]
    with SessionLocal() as db:
        db.get(Report,identity).status='已通过';db.commit()
    assert client.get('/api/v1/public/stations/').json()['items'][0]['id']==ids[1]
    with SessionLocal() as db:
        db.get(Report,identity).visibility='内部可见';db.commit()
    assert client.get('/api/v1/public/stations/').json()['items'][0]['id']==ids[0]


def test_insufficient_checks_do_not_create_a_perfect_quality_score(client):
    ids,job=fixtures()
    with SessionLocal() as db:
        report(db,job,ids[0],100,evidence={'counted':1})
        db.commit()
        r=rankings(db,ids)[ids[0]]
        assert r['testScore'] is None and r['composite'] is None
        assert r['availability']==100 and r['requestCount']==10
