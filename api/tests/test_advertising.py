from datetime import timedelta
import io

from PIL import Image
from sqlalchemy import select

from app import advertising_service as policy
from app.db import SessionLocal
from app.models import AdTrafficEvent, Record, User
from .conftest import login

API = '/api/v1'


def values(**overrides):
    today = policy.clock().date()
    return {**dict(name='排期广告', description='简短介绍', body='完整介绍', creative='', target='https://example.com/start?invite=abc&utm_source=kugni', placement='list_top', start=today.isoformat(), end=(today+timedelta(days=10)).isoformat(), paused=False, status='投放中'), **overrides}


def create(client, data=None):
    r = client.post(API+'/admin/records/campaigns/', json={'values': data or values()})
    assert r.status_code == 201, r.text
    return r.json()


def patch(client, id, **data):
    return client.patch(f'{API}/admin/records/campaigns/{id}/', json={'values': data})


def test_packages_share_inventory_entire_interval_and_adjacent_dates(client):
    login(client)
    a = create(client, values(placement='full'))
    b = create(client, values(placement='full'))
    denied = client.post(API+'/admin/records/campaigns/', json={'values': values(placement='sponsor')})
    assert denied.status_code == 409 and '全站角标' in denied.text
    assert patch(client, a['id'], description='编辑排除自身').status_code == 200
    pause = client.post(API+'/admin/advertising/bulk/', json={'ids':[a['id']], 'action':'pause'})
    assert pause.json()['results'][0]['ok'] is True
    c = create(client, values(placement='sponsor'))
    resume = client.post(API+'/admin/advertising/bulk/', json={'ids':[a['id']], 'action':'resume'})
    assert resume.json()['results'][0]['ok'] is False
    assert '档期已满' in resume.text
    # One long slot conflicts with disjoint reservations even if not full today.
    start = policy.clock().date()+timedelta(days=30)
    end = start+timedelta(days=1)
    create(client, values(placement='sponsor', start=str(start), end=str(end)))
    create(client, values(placement='sponsor', start=str(start), end=str(end)))
    denied = client.post(API+'/admin/records/campaigns/', json={'values':values(placement='full', start=str(start-timedelta(days=3)), end=str(end+timedelta(days=3)))})
    assert denied.status_code == 409
    create(client, values(placement='sponsor', start=str(end), end=str(end+timedelta(days=1))))
    config = client.get(API+'/public/advertising/').json()
    assert len(config['sponsor']) == 2 and len(config['listTop']) == 1 and len(config['footer']) == 1
    assert len(config['rankTop']) == 0 # full never includes rank_top
    assert {r['id'] for r in config['sponsor']} == {b['id'], c['id']}


def test_list_capacity_and_unlimited_footer(client):
    login(client)
    for _ in range(4): create(client, values(placement='list_footer'))
    denied = client.post(API+'/admin/records/campaigns/', json={'values':values()})
    assert denied.status_code == 409
    for _ in range(7): create(client, values(placement='footer'))
    config = client.get(API+'/public/advertising/').json()
    assert len(config['footer']) == 11


def test_beijing_half_open_dates_and_validation(client, monkeypatch):
    login(client)
    ad = create(client, values(start='2026-12-01', end='2026-12-02'))
    with SessionLocal() as db:
        row = db.get(Record, ad['id'])
        assert not policy.active(row, policy.date_value('2026-11-30','date'))
        assert policy.active(row, policy.date_value('2026-12-01','date'))
        assert policy.active(row, policy.date_value('2026-12-02','date')-timedelta(microseconds=1))
        assert not policy.active(row, policy.date_value('2026-12-02','date'))
    assert patch(client, ad['id'], end='2026-12-01').status_code == 422
    assert patch(client, ad['id'], name='长'*101).status_code == 422
    assert patch(client, ad['id'], description='长'*101).status_code == 422
    assert patch(client, ad['id'], body='长'*501).status_code == 422
    assert patch(client, ad['id'], paused='false').status_code == 422
    assert patch(client, ad['id'], target='javascript:alert(1)').status_code == 422


def test_rank_requires_enabled_station_and_returns_real_record(client):
    login(client)
    denied = client.post(API+'/admin/records/campaigns/', json={'values':values(placement='rank_top')})
    assert denied.status_code == 422
    with SessionLocal() as db:
        station = db.scalar(select(Record).where(Record.module=='stations', Record.status=='已收录'))
        target = station.data['domain'] + '/register?invite=abc'
        sid = station.id
    ad = create(client, values(placement='rank_top', target=target))
    assert ad['stationId'] == sid
    assert client.get(API+'/public/advertising/').json()['rankTop'][0]['stationId'] == sid


def test_preview_does_not_save_and_bulk_returns_individual_results(client):
    login(client)
    before = client.get(API+'/admin/records/campaigns/').json()['total']
    r = client.post(API+'/admin/advertising/check/', json={'values':values()})
    assert r.status_code == 200 and r.json()['positions'] == ['list_top']
    assert client.get(API+'/admin/records/campaigns/').json()['total'] == before
    a = create(client)
    result = client.post(API+'/admin/advertising/bulk/', json={'ids':[a['id'],'missing-ad'], 'action':'pause'}).json()
    assert [r['ok'] for r in result['results']] == [True,False]
    assert client.get(API+'/public/advertising/').json()['listTop'] == []


def test_server_redirect_preserves_url_and_deduplicates_clicks_and_exposures(client):
    login(client)
    ad = create(client)
    data = dict(campaignId=ad['id'], position='list_top', kind='impression', path='/categories/enterprise/', visit='visit-advertising-0001', visitor='visitor-advertising-0001')
    client.headers['user-agent'] = 'Mozilla/5.0 Chrome/120.0'
    for _ in range(2): assert client.post(API+'/public/advertising/events/', json=data).status_code == 200
    query = dict(position='list_top', path=data['path'], visit=data['visit'], visitor=data['visitor'])
    for _ in range(2):
        r = client.get(API+'/go/'+ad['id']+'/', params=query, follow_redirects=False)
        assert r.status_code == 302 and r.headers['location'] == ad['target']
        assert 'noindex' in r.headers['x-robots-tag']
    # A legacy client click cannot double count a redirect.
    old = client.post(API+'/track/events/', json=dict(id='old-advertising-click-0001', visitor=data['visitor'], kind='adclick', path='/', campaignId=ad['id']))
    assert old.json()['ignored']
    with SessionLocal() as db:
        rows = list(db.scalars(select(AdTrafficEvent)))
        assert sorted(r.kind for r in rows) == ['click','impression']
    report = client.get(API+'/admin/advertising/statistics/', params=dict(start=values()['start'], end=values()['end'], id=ad['id'])).json()
    assert report['clicks'] == report['impressions'] == 1
    assert report['items'][0]['position'] == 'list_top' and report['items'][0]['ctr'] == 100
    assert client.get(API+'/go/'+ad['id']+'/', params={**query,'position':'rank_top'},follow_redirects=False).status_code == 404


def test_orders_receipt_preview_apply_refund_renew_are_separate(client):
    login(client)
    draft = {k:v for k,v in values().items() if k not in ['paused','status']}
    r = client.post(API+'/admin/advertising/orders/',json={'values':dict(**draft,advertiser='测试广告主',contact='test@example.com',amount='123.45')})
    assert r.status_code == 200, r.text
    order = r.json(); endpoint = f'{API}/admin/advertising/orders/{order["id"]}/action/'
    assert client.get(API+'/public/advertising/').json()['listTop'] == []
    assert client.post(endpoint,json={'action':'preview'}).status_code == 409
    r=client.post(endpoint,json={'action':'receipt','reference':'PAY-123456'})
    assert r.status_code==200,r.text
    assert client.get(API+'/public/advertising/').json()['listTop'] == []
    preview=client.post(endpoint,json={'action':'preview'}).json()
    assert preview['positions']==['list_top']
    assert client.post(endpoint,json={'action':'apply','token':'wrong'}).status_code==409
    applied=client.post(endpoint,json={'action':'apply','token':preview['token']})
    assert applied.status_code==200,applied.text
    assert len(client.get(API+'/public/advertising/').json()['listTop'])==1
    assert client.post(endpoint,json={'action':'apply','token':preview['token']}).status_code==409
    assert client.post(endpoint,json={'action':'refund','amount':'200','reference':'REFUND-0001'}).status_code==422
    r=client.post(endpoint,json={'action':'refund','amount':'23.45','reference':'REFUND-0001'})
    assert r.status_code==200 and r.json()['status']=='部分退款'
    r=client.post(endpoint,json={'action':'renew','amount':'100','start':values()['end'],'end':str(policy.clock().date()+timedelta(days=20))})
    assert r.status_code==200
    assert len(client.get(API+'/admin/advertising/orders/').json()['items'])==2
    assert len(client.get(API+'/public/advertising/').json()['listTop'])==1
    assert client.post(endpoint,json={'action':'cancel'}).status_code==409
    renewed=next(r for r in client.get(API+'/admin/advertising/orders/').json()['items'] if r['id']!=order['id'])
    renewal_endpoint=f'{API}/admin/advertising/orders/{renewed["id"]}/action/'
    assert client.post(renewal_endpoint,json={'action':'receipt','reference':'RENEW-PAY-0001'}).status_code==200
    preview=client.post(renewal_endpoint,json={'action':'preview'}).json()
    assert preview['values']['start']==draft['start']
    assert preview['values']['end']==renewed['end']
    assert client.post(renewal_endpoint,json={'action':'apply','token':preview['token']}).status_code==200
    current=client.get(API+'/public/advertising/').json()['listTop']
    assert len(current)==1 and current[0]['start']==draft['start'] and current[0]['end']==renewed['end']


def test_publisher_rbac_and_automated_traffic_filter(client):
    login(client)
    ad=create(client)
    login(client,'local-publisher@kugni.com')
    assert client.get(API+'/admin/advertising/').json()['items']==[]
    assert client.post(API+'/admin/advertising/check/',json={'values':dict(**values(),id=ad['id'])}).status_code==404
    assert client.post(API+'/admin/advertising/orders/',json={'values':{}}).status_code==403
    params=dict(start=values()['start'],end=values()['end'],traffic='automated')
    assert client.get(API+'/admin/advertising/statistics/',params=params).status_code==403
    assert client.post(f'{API}/admin/records/campaigns/{ad["id"]}/actions/resume/',json={}).status_code==403


def test_ad_image_uploads_are_sanitized_and_gif_animation_preserved(client):
    login(client)
    for fmt, name in [('PNG','a.png'),('ICO','a.ico'),('GIF','a.gif')]:
        data=io.BytesIO()
        image=Image.new('RGBA',(32,32),'blue')
        if fmt=='GIF': image.save(data,format=fmt,save_all=True,append_images=[Image.new('RGBA',(32,32),'red')],duration=100,loop=0)
        else: image.save(data,format=fmt)
        r=client.post(API+'/uploads/',files={'file':(name,data.getvalue(),'application/octet-stream')})
        assert r.status_code==201,r.text
        assert r.json()['url'].endswith('.gif' if fmt=='GIF' else '.webp')
    r=client.post(API+'/uploads/',files={'file':('bad.gif',b'<script>alert(1)</script>','image/gif')})
    assert r.status_code==422


def test_ordinary_entries_and_automated_filters_are_separate(client):
    login(client)
    ad=create(client)
    with SessionLocal() as db:
        station=db.scalar(select(Record).where(Record.module=='stations',Record.status=='已收录'))
        station_slug=station.slug
    for agent,visit in [('Mozilla/5.0 Chrome/120.0','human-advertising-visit'),('HeadlessChrome/120.0','robot-advertising-visit')]:
        payload=dict(campaignId=ad['id'],position='list_top',kind='impression',path='/models/',visit=visit,visitor='visitor-advertising-0001')
        assert client.post(API+'/public/advertising/events/',json=payload,headers={'User-Agent':agent}).status_code==200
    for kind in ['detail','outbound']:
        payload=dict(stationId=station_slug,position='directory',kind=kind,path='/stations/',visit='ordinary-advertising-visit',visitor='visitor-advertising-0001')
        for _ in range(2): assert client.post(API+'/public/advertising/events/',json=payload).status_code==200
    params=dict(start=values()['start'],end=values()['end'])
    report=client.get(API+'/admin/advertising/statistics/',params=params).json()
    assert (report['impressions'],report['detail'],report['outbound'])==(2,1,1)
    for traffic in ['human','automated']:
        report=client.get(API+'/admin/advertising/statistics/',params={**params,'traffic':traffic}).json()
        assert report['impressions']==1
    exported=client.get(API+'/admin/advertising/statistics/',params={**params,'export':'true'})
    assert exported.status_code==200 and 'campaignId' in exported.text


def test_calendar_includes_package_usage_without_leaking_other_owners(client):
    login(client)
    ad=create(client,values(placement='full'))
    login(client,'local-publisher@kugni.com')
    response=client.get(API+'/admin/advertising/calendar/',params={'month':values()['start'][:7]})
    assert response.status_code==200
    today=next(d for d in response.json()['days'] if d['date']==values()['start'])
    sponsor=next(s for s in today['slots'] if s['code']=='sponsor')
    assert sponsor['used']==1 and sponsor['remaining']==1
    assert sponsor['items']==[{'id':'','name':'其他广告已预约'}]


def test_renewal_with_a_future_gap_does_not_replace_the_current_ad(client):
    login(client)
    ad=create(client)
    original={k:v for k,v in values().items() if k not in ['paused','status']}
    response=client.post(API+'/admin/advertising/orders/',json={'values':dict(**original,campaignId=ad['id'],advertiser='广告主',contact='test@example.com',amount='100')})
    assert response.status_code==200,response.text
    order=response.json()
    endpoint=f'{API}/admin/advertising/orders/{order["id"]}/action/'
    assert client.post(endpoint,json={'action':'receipt','reference':'INITIAL-PAY-001'}).status_code==200
    preview=client.post(endpoint,json={'action':'preview'}).json()
    assert client.post(endpoint,json={'action':'apply','token':preview['token']}).status_code==200
    start=str(policy.clock().date()+timedelta(days=20));end=str(policy.clock().date()+timedelta(days=30))
    assert client.post(endpoint,json={'action':'renew','amount':'100','start':start,'end':end}).status_code==200
    renewal=next(r for r in client.get(API+'/admin/advertising/orders/').json()['items'] if r['id']!=order['id'])
    renewed_endpoint=f'{API}/admin/advertising/orders/{renewal["id"]}/action/'
    assert client.post(renewed_endpoint,json={'action':'receipt','reference':'FUTURE-PAY-001'}).status_code==200
    preview=client.post(renewed_endpoint,json={'action':'preview'}).json()
    assert preview['campaignId'] is None and preview['values']['start']==start
    applied=client.post(renewed_endpoint,json={'action':'apply','token':preview['token']})
    assert applied.status_code==200,applied.text
    assert applied.json()['campaignId']!=ad['id']
    current=client.get(API+'/public/advertising/').json()['listTop']
    assert len(current)==1 and current[0]['id']==ad['id'] and current[0]['end']==original['end']
