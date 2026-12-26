import pytest

from app.db import SessionLocal
from app.models import Record
from app.station_visits import destination


def test_official_redirect_preserves_registered_invite_and_utm_without_accepting_query_targets(client):
    target = 'https://official.example/register?aff=Aa42&utm_source=kugni&encoded=a%2Bb#start'
    with SessionLocal() as db:
        db.add(Record(module='stations',slug='visit-test',name='Visit test',status='已收录',
                      data={'domain':'https://official.example','registerUrl':target}))
        db.commit()
    response=client.get('/api/v1/public/stations/visit-test/visit/?target=https://other.example',follow_redirects=False)
    assert response.status_code==302 and response.headers['location']==target
    assert response.headers['cache-control']=='no-store' and response.headers['x-robots-tag']=='noindex, nofollow'
    assert client.get('/api/v1/public/stations/not-real/visit/',follow_redirects=False).status_code==404


@pytest.mark.parametrize('bad', ['javascript:alert(1)','https://user:password@official.example',
                               'http://127.0.0.1/','http://localhost/','https://official.example/\r\nLocation:bad'])
def test_invalid_registration_address_falls_back_to_official_domain(bad):
    assert destination({'registerUrl':bad,'domain':'https://official.example'})=='https://official.example'


def test_hidden_station_never_redirects(client):
    with SessionLocal() as db:
        db.add(Record(module='stations',slug='visit-hidden',name='Hidden',status='草稿',data={'domain':'https://official.example'}))
        db.commit()
    assert client.get('/api/v1/public/stations/visit-hidden/visit/',follow_redirects=False).status_code==404
