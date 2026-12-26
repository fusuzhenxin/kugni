from uuid import uuid4
from sqlalchemy import select
from app.db import SessionLocal
from app.models import AnalyticsEvent
from app.acquisition import summarize


def test_campaign_survives_navigation_and_events_are_deduplicated(client):
    visitor,session=uuid4().hex,uuid4().hex
    def event(kind,path='/',**extra):
        body=dict(id=uuid4().hex,visitor=visitor,session=session,kind=kind,path=path,**extra)
        assert client.post('/api/v1/track/events/',json=body).status_code==200
        return body
    first=event('pageview',utmSource='veridrop',utmMedium='referral',utmCampaign='launch',entryPath='/pricing/?api_key=never-store')
    event('pageview','/tools/api-check/',utmSource='should-not-overwrite')
    started=event('test_start','/tools/api-check/')
    assert client.post('/api/v1/track/events/',json=started).status_code==200
    event('test_complete','/tools/api-check/reports/example/')
    with SessionLocal()as db:
        rows=list(db.scalars(select(AnalyticsEvent)))
        assert len(rows)==4
        assert all(r.attribution['utmSource']=='veridrop'for r in rows)
        assert all(r.attribution['entryPath']=='/pricing/'for r in rows)
        summary=summarize(rows)
        assert summary[0]['testStarts']==summary[0]['testCompletes']==1
        assert summary[0]['completionRate']==100


def test_campaign_labels_do_not_capture_secrets_or_full_urls(client):
    body=dict(id=uuid4().hex,visitor=uuid4().hex,session=uuid4().hex,kind='pageview',path='/pricing/',utmSource='sk-private',utmCampaign='https://example.com/?token=secret',entryPath='/admin/?password=secret')
    assert client.post('/api/v1/track/events/',json=body).status_code==200
    with SessionLocal()as db:
        data=db.scalar(select(AnalyticsEvent)).attribution
        assert data['utmSource']==data['utmCampaign']==''
        assert data['entryPath']=='/pricing/'
