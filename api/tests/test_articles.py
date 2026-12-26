from sqlalchemy import select
from app.db import SessionLocal
from app.models import Record
from app.localization import valid_translation
import json
from pathlib import Path


def test_article_list_only_published_summaries_and_details_are_public(client):
    with SessionLocal()as db:
        db.add_all([Record(module='articles',name='Guide',slug='public-guide',status='已发布',data={'body':'## Real guide','summary':'Public text'}),Record(module='articles',name='Private draft',slug='private-guide',status='草稿',data={'body':'Never expose this'})]);db.commit()
    listing=client.get('/api/v1/public/articles/').json()
    assert listing['total']==1 and listing['items'][0]['slug']=='public-guide'
    assert 'body'not in listing['items'][0]
    assert client.get('/api/v1/public/content/?path=/articles/public-guide').json()['article']['body']=='## Real guide'
    assert client.get('/api/v1/public/content/?path=/articles/private-guide').json()['article']is None
    assert '/articles' in [r['path']for r in client.get('/api/v1/public/catalog/').json()['routes']]


def test_original_english_guides_preserve_reference_urls_and_contain_no_chinese():
    rows=json.loads((Path(__file__).resolve().parents[2]/'shared/original-guides-20261211.json').read_text(encoding='utf-8'))
    assert len(rows)==6
    for r in rows:
        assert valid_translation(r['body'],r['englishBody']),r['slug']
        assert valid_translation(r['name'],r['englishName'])
        assert len(r['body'])>600


def test_url_validation_understands_markdown_and_quoted_links():
    assert valid_translation('访问 `https://example.com/api` 或“https://example.com/”。','Visit https://example.com/api or https://example.com/.')
    assert not valid_translation('访问 `https://example.com/api`','Visit https://evil.example/api')
