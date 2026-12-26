import json
from sqlalchemy import select, event
from app.db import SessionLocal, engine
from app.models import Record
from app.public_discovery import sitemap_rows


def test_discovery_tracks_new_and_hidden_records_without_exporting_private_fields(client):
    with SessionLocal() as db:
        db.add(Record(id='discovery-current', module='stations', slug='discovery-current', name='New public station', status='已收录',
                      data={'summary':'Fresh public summary', 'domain':'https://example.com', 'models':['GPT'], 'apiKey':'never-export-key',
                            '_channelSnapshot':{'credential':'never-export-snapshot'}, 'note':'never-export-note'}))
        db.add(Record(id='discovery-hidden', module='stations', slug='discovery-hidden', name='Hidden station', status='已隐藏', data={}))
        db.add(Record(module='source-pricing', slug='discovery-hidden', name='Private quotes', status='已发布', data={'rows':[{'cells':['never-export-quote']}]}))
        db.commit()
    response = client.get('/api/v1/public/discovery/stations/')
    assert response.status_code == 200
    data = response.json()
    station = next(r for r in data['items'] if r['slug']=='discovery-current')
    assert station['summary']=='Fresh public summary' and station['modelCount'] is None
    assert station['updatedAt'] and station['url'].endswith('/stations/discovery-current/')
    assert not any(r['slug']=='discovery-hidden' for r in data['items'])
    assert 'never-export' not in response.text
    assert 'never-export-quote' not in client.get('/api/v1/public/discovery/pricing/').text
    with SessionLocal() as db:
        row=db.get(Record,'discovery-current');row.data={**row.data,'summary':'Edited public summary'};db.commit()
    assert 'Edited public summary' in client.get('/api/v1/public/discovery/stations/').text


def test_discovery_exports_exact_models_and_keeps_unknown_quote_units(client):
    with SessionLocal() as db:
        row=db.scalar(select(Record).where(Record.module=='stations',Record.status=='已收录'))
        slug=row.slug
        quote=db.scalar(select(Record).where(Record.module=='source-pricing',Record.slug==slug))
        if quote is None:quote=Record(module='source-pricing',slug=slug,name='Public quotes',status='已发布');db.add(quote)
        quote.data={'rows':[{'cells':['exact-model','public-group','0.5x','单位未确认'],'privateToken':'never-export'}], 'modelIds':['exact-model'], 'billingRules':{'password':'never-export'}}
        db.add(Record(module='model-directory',slug='draft-discovery-model',name='Unpublished model',status='草稿',data={}))
        db.add(Record(module='model-directory',slug='published-discovery-model',name='Published model',status='已发布',data={'model':{'modelId':'published-model','organization':{'nameEn':'Publisher'}}}))
        db.commit()
    station=next(r for r in client.get('/api/v1/public/discovery/stations/').json()['items'] if r['slug']==slug)
    assert station['modelCount']==1
    prices=client.get('/api/v1/public/discovery/pricing/')
    assert '单位未确认' in prices.text and 'never-export' not in prices.text
    catalog=client.get('/api/v1/public/discovery/models/').json()
    assert catalog['catalogTotal']==len(catalog['catalog'])>0
    assert not any(r['slug']=='draft-discovery-model' for r in catalog['catalog'])
    assert client.get('/api/v1/public/discovery/accounts/').status_code==404


def test_sitemap_deduplicates_and_honors_publication_and_index_policy(client):
    with SessionLocal() as db:
        db.add(Record(module='seo',name='Discovery index policy',status='启用',data={'path':'/developers','index':'否'}))
        row=db.scalar(select(Record).where(Record.module=='stations',Record.status=='已收录'));slug=row.slug;row.status='已隐藏';db.commit()
    entries=client.get('/api/v1/public/sitemap/').json()['items']
    paths=[r['path'] for r in entries]
    assert len(paths)==len(set(paths))
    assert '/developers/' not in paths and '/stations/'+slug+'/' not in paths
    assert '/tools/model-fingerprint/' in paths
    assert not any(p.startswith(('/auth/','/account/','/admin/')) for p in paths)
    assert all(r['group'] in ['pages','stations','models','plans','content'] and r['allowIndex'] for r in entries)


def test_sitemap_does_not_advertise_untranslated_imported_model(client):
    with SessionLocal() as db:
        db.add(Record(module='model-directory',slug='discovery-untranslated',name='Pending English model',status='已发布',
                      data={'model':{'description':{'zh':'未翻译的发现层说明'},'organization':{'nameEn':'Publisher'}}}))
        db.commit()
    row=next(r for r in client.get('/api/v1/public/sitemap/').json()['items'] if r['path']=='/models/discovery-untranslated/')
    assert row['direct'] and not row['englishReady']


def test_sitemap_uses_bounded_queries_instead_of_fetching_each_page(client):
    statements=[]
    def collect(*args):statements.append(args[2])
    event.listen(engine,'before_cursor_execute',collect)
    try:
        response=client.get('/api/v1/public/sitemap/')
        assert response.status_code==200
        assert len(statements)<20
    finally:event.remove(engine,'before_cursor_execute',collect)
