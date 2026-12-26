from sqlalchemy import select

from app.db import SessionLocal
from app.models import Record, now
from .conftest import login, register

API = '/api/v1'
MODULE = 'pricing-model-aliases'


def fixture_records():
    with SessionLocal() as db:
        station = db.scalar(select(Record).where(Record.module == 'stations', Record.slug == 'aicodemirror'))
        model = Record(id='standard-test', module='model-directory', name='Standard Test', status='已发布',
                       data={'modelId': 'gpt-standard-test', 'vendor': 'OpenAI', 'model': {'releaseDate': now().date().isoformat()}})
        draft = Record(id='standard-draft', module='model-directory', name='Draft Test', status='草稿',
                       data={'modelId': 'gpt-draft-test', 'vendor': 'OpenAI'})
        db.add_all([model, draft])
        db.commit()
        return station.id


def mapping_values(station, **changes):
    return dict(name='Reviewed alias', station=station, sourceModelId='station-fast-route',
                standardModel='standard-test', evidenceUrl='https://example.com/models',
                notes='Documentation confirms the exact version and specification.', status='启用') | changes


def test_catalog_uses_published_standard_models_and_only_active_station_scoped_aliases(client):
    station = fixture_records()
    login(client)
    created = client.post(API + '/admin/records/' + MODULE + '/', json={'values': mapping_values(station)})
    assert created.status_code == 201, created.text
    identity = created.json()['id']
    data = client.get(API + '/public/pricing/').json()
    assert data['modelCatalog'] == [{'modelId': 'gpt-standard-test', 'name': 'Standard Test', 'vendor': 'OpenAI'}]
    assert data['modelAliases'] == [dict(stationId=station, sourceModelId='station-fast-route',
                                        modelId='gpt-standard-test', evidenceUrl='https://example.com/models')]
    assert 'notes' not in data['modelAliases'][0]
    summary = client.get(API + '/public/pricing/?summary=true').json()
    assert 'modelCatalog' not in summary and 'modelAliases' not in summary
    context = client.get(API + '/admin/context/').json()
    # New configuration reuses the admin's searchable relation choices.
    assert any(r['id'] == 'standard-test' for r in context['choices']['model-directory'])
    record = client.get(API + '/admin/records/' + MODULE + '/' + identity + '/').json()
    updated = client.patch(API + '/admin/records/' + MODULE + '/' + identity + '/',
                           json={'values': {'version': record['version'], 'status': '停用'}})
    assert updated.status_code == 200, updated.text
    assert client.get(API + '/public/pricing/').json()['modelAliases'] == []


def test_alias_requires_evidence_published_target_and_unique_station_identity(client):
    station = fixture_records()
    login(client)
    for changes in [dict(notes=''), dict(evidenceUrl=''), dict(standardModel='standard-draft'),
                    dict(standardModel=station), dict(sourceModelId='bad\nmodel')]:
        response = client.post(API + '/admin/records/' + MODULE + '/', json={'values': mapping_values(station, **changes)})
        expected = 404 if changes.get('standardModel') == station else 422
        assert response.status_code == expected, response.text
    response = client.post(API + '/admin/records/' + MODULE + '/', json={'values': mapping_values(station)})
    assert response.status_code == 201, response.text
    duplicate = client.post(API + '/admin/records/' + MODULE + '/', json={'values': mapping_values(station)})
    assert duplicate.status_code == 409, duplicate.text
    # The same routing name can mean something different at another station.
    with SessionLocal() as db:
        other = db.scalar(select(Record).where(Record.module == 'stations', Record.id != station))
        other_id = other.id
    response = client.post(API + '/admin/records/' + MODULE + '/', json={'values': mapping_values(other_id)})
    assert response.status_code == 201, response.text
    with SessionLocal() as db:
        model = db.get(Record, 'standard-test')
        model.status = '草稿'
        db.commit()
    assert client.get(API + '/public/pricing/').json()['modelAliases'] == []


def test_members_cannot_manage_model_aliases(client):
    station = fixture_records()
    register(client)
    response = client.post(API + '/admin/records/' + MODULE + '/', json={'values': mapping_values(station)})
    assert response.status_code == 403


def test_recent_comparison_policy_respects_age_retirement_and_explicit_controls():
    from datetime import date
    from app.pricing_models import comparison_eligible
    today = date(2026, 12, 11)

    def eligible(released, **data):
        model = {'releaseDate': released, **data.pop('source', {})}
        return comparison_eligible(Record(status='已发布', data={'model': model, **data}), today)

    assert eligible('2026-12-11')
    assert eligible('2026-06-14')  # Inclusive 180-day boundary.
    assert not eligible('2026-06-13')
    assert not eligible('2025-11-13')
    assert not eligible('2024-11-20')
    assert not eligible('2026-12-12')
    assert not eligible('not-a-date')
    assert not eligible(None)
    assert eligible('2026-11')
    assert not eligible('2026-11-31')
    assert not eligible('2026-12-01', comparisonVisibility='隐藏')
    assert eligible('2024-11-20', comparisonVisibility='显示')
    assert not eligible('2026-12-01', lifecycle='已停用', comparisonVisibility='显示')
    assert not eligible('2026-12-01', lifecycle='已弃用')
    assert not eligible('2026-12-01', source={'deprecated': True}, comparisonVisibility='显示')
    assert not eligible('2026-12-01', source={'isActive': False})
    assert not eligible('2026-12-01', source={'shutdownDate': '2026-12-11'})


def test_hiding_standard_model_removes_alias_and_collection_keeps_display_controls(client):
    station = fixture_records()
    login(client)
    response = client.post(API + '/admin/records/' + MODULE + '/', json={'values': mapping_values(station)})
    assert response.status_code == 201, response.text
    model = client.get(API + '/admin/records/model-directory/standard-test/').json()
    response = client.patch(API + '/admin/records/model-directory/standard-test/', json={'values': {
        'version': model['version'], 'name': model['name'], 'comparisonVisibility': '隐藏', 'lifecycle': '已停用'}})
    assert response.status_code == 200, response.text
    public = client.get(API + '/public/pricing/').json()
    assert public['modelCatalog'] == [] and public['modelAliases'] == []
    with SessionLocal() as db:
        from app.collection import upsert_catalog
        row = db.get(Record, 'standard-test')
        row.slug = 'standard-fixture'
        db.flush()
        upsert_catalog(db, 'model-directory', row.slug, 'Updated from feed', {
            'modelId': 'gpt-standard-test', 'model': {'releaseDate': now().date().isoformat()}}, preserve=False)
        db.commit()
        assert row.data['comparisonVisibility'] == '隐藏' and row.data['lifecycle'] == '已停用'
