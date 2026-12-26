from sqlalchemy import select

from app.db import SessionLocal
from app.models import Record
from .conftest import login, register

API = '/api/v1'


def test_station_order_benefit_publication_and_validation(client):
    login(client)
    rows = client.get(API + '/public/stations/?page_size=100').json()['items']
    first, target = rows[0], rows[-1]
    saved_metrics = (target.get('sourceUptime'), target.get('sourceLatency'))
    for row, values in [(first, {'rank': 999999}), (target, {'rank': '1', 'listBenefit': '核验福利：注册送5元额度'})]:
        result = client.patch(f"{API}/admin/records/stations/{row['id']}/", json={'values': values})
        assert result.status_code == 200, result.text
    rows = client.get(API + '/public/stations/?page_size=100').json()['items']
    assert rows[0]['id'] == target['id'] and rows[-1]['id'] == first['id']
    assert rows[0]['rank'] == 1 and rows[0]['listBenefit'] == '核验福利：注册送5元额度'
    assert client.get(API + '/admin/records/stations/').json()['items'][0]['id'] == target['id']
    assert rows[0]['registerUrl'] == target.get('registerUrl')
    assert (rows[0].get('sourceUptime'), rows[0].get('sourceLatency')) == saved_metrics
    with SessionLocal() as db:
        translated = list(db.scalars(select(Record).where(Record.module == 'translations', Record.data['recordId'].as_string() == target['id'])))
        assert any(row.data.get('field') == 'listBenefit' and row.data['source'] == '核验福利：注册送5元额度' for row in translated)
    for values in [{'rank': 0}, {'rank': -1}, {'rank': 1.5}, {'rank': True}, {'rank': 1000001}, {'listBenefit': '福' * 81}, {'listBenefit': {}}]:
        result = client.patch(f"{API}/admin/records/stations/{target['id']}/", json={'values': values})
        assert result.status_code == 422, (values, result.text)
    context = client.get(API + '/admin/context/').json()
    station_module = next(m for m in context['modules'] if m['key'] == 'stations')
    assert {'rank', 'listBenefit'} <= {f['key'] for f in station_module['fields']}
    assert {'rank', 'listBenefit'} <= set(station_module['bulkFields'])
    result = client.patch(f"{API}/admin/records/stations/{target['id']}/", json={'values': {'rank': '', 'listBenefit': ''}})
    assert result.status_code == 200
    assert client.get(API + '/public/stations/?page_size=100').json()['items'][-1]['id'] == target['id']


def test_station_bulk_edit_and_member_permissions(client):
    login(client)
    ids = [r['id'] for r in client.get(API + '/public/stations/').json()['items'][:2]]
    result = client.post(API + '/admin/records/stations/bulk/', json={'ids': ids, 'action': 'edit', 'values': {'rank': 8, 'listBenefit': '统一核验福利'}})
    assert result.status_code == 200, result.text
    with SessionLocal() as db:
        for id in ids:
            row = db.get(Record, id)
            assert row.data['rank'] == 8 and row.data['listBenefit'] == '统一核验福利'
    client.post(API + '/auth/logout/')
    register(client)
    assert client.patch(f'{API}/admin/records/stations/{ids[0]}/', json={'values': {'rank': 1}}).status_code == 403
