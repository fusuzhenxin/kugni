from datetime import timedelta
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Record, now


def test_family_catalog_uses_current_exact_models_and_preserves_detail_endpoint(client):
    recent = (now() - timedelta(days=1)).date().isoformat()
    with SessionLocal() as db:
        db.add_all([
            Record(module='model-directory', slug='series-active', name='Active', status='已发布', data={'modelId':'gpt-series-active', 'model':{'modelId':'gpt-series-active','releaseDate':recent,'organization':{'organizationId':'openai'}}, 'collectedAt':'2026-12-12'}),
            Record(module='model-directory', slug='series-retired', name='Retired', status='已发布', data={'modelId':'gpt-series-retired', 'model':{'modelId':'gpt-series-retired','releaseDate':recent,'deprecated':True,'organization':{'organizationId':'openai'}}}),
            Record(module='model-directory', slug='series-other', name='Other', status='已发布', data={'modelId':'claude-series-active','model':{'modelId':'claude-series-active','releaseDate':recent,'organization':{'organizationId':'anthropic'}}}),
        ])
        db.commit()
    family = client.get('/api/v1/public/model-directory/?family=GPT').json()
    ids = [r['modelId'] for r in family['items']]
    assert 'gpt-series-active' in ids
    assert 'gpt-series-retired' not in ids and 'claude-series-active' not in ids
    assert all(r['modelId'].startswith(('gpt', 'o1', 'o3', 'o4', 'codex')) for r in family['items'])
    assert client.get('/api/v1/public/model-directory/?slug=series-retired').json()['items'][0]['modelId'] == 'gpt-series-retired'
