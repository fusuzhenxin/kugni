from sqlalchemy import select
from app.db import SessionLocal
from app.models import Record


def test_scoped_pricing_keeps_exact_identity_and_small_catalog(client):
    with SessionLocal() as db:
        station = db.scalar(select(Record).where(Record.module=='stations'))
        db.add(Record(module='model-directory',name='Projection model',slug='projection-model',status='已发布',data={'modelId':'gpt-projection','comparisonVisibility':'显示'}))
        db.add(Record(module='source-pricing',name=station.name,slug=station.slug,status='已发布',data={'station':station.slug,'rows':[
            {'cells':['gpt-projection','A'],'pricing':{'unitVerified':True,'currency':'USD','unit':'百万 Token','input':1,'output':2}},
            {'cells':['gpt-projection-thinking','B'],'pricing':{'unitVerified':True,'currency':'USD','unit':'百万 Token','input':3,'output':4}},
        ]}))
        db.commit()
    catalog=client.get('/api/v1/public/pricing/?catalog=true').json()
    model=next(m for m in catalog['modelCatalog']if m['modelId']=='gpt-projection')
    assert model['stationCount']==model['verifiedCount']==1
    assert all(not s['rows'] for s in catalog['source'])
    scoped=client.get('/api/v1/public/pricing/?model=gpt-projection').json()
    assert scoped['selectedModel']=='gpt-projection' and scoped['scoped'] is True
    assert [r['cells'][0]for s in scoped['source']for r in s['rows']]==['gpt-projection']
    assert client.get('/api/v1/public/pricing/?model=not-a-model').json()['source']==[]
    assert client.get('/api/v1/public/pricing/?model=').json()['selectedModel']=='gpt-projection'
