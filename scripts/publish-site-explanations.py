"""Publish current methodology/about copy and review exact pending English text."""
import sys,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'api'))
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Record
from app.localization import sync_record,builtins,valid_translation,reuse_translations
from app.cache import enqueue_invalidation,flush_invalidations

def publish():
    reviewed=json.loads((ROOT/'shared/editorial-translations-20261211.json').read_text(encoding='utf-8'))
    done=0
    with SessionLocal()as db:
        for page in json.loads((ROOT/'shared/site-explanations-20261211.json').read_text(encoding='utf-8')):
            row=db.scalar(select(Record).where(Record.module=='page-content',Record.data['path'].as_string()==page['path']))
            if not row:row=Record(module='page-content',name=page['title'],slug=page['path'].strip('/'),status='已发布');db.add(row)
            row.name=page['title'];row.data={**(row.data or {}),'path':page['path'],'title':page['title'],'description':page['description'],'document':page['document']}
            reviewed.update({page['title']:page['englishTitle'],page['description']:page['englishDescription']})
            for original,translated in zip(page['document'],page['englishDocument']):
                reviewed.update(dict(zip(original,translated)))
            db.flush();sync_record(db,row,builtins())
            for seo in db.scalars(select(Record).where(Record.module=='seo',Record.data['path'].as_string()==page['path'])):
                seo.data={**seo.data,'title':page['title'],'description':page['description']};sync_record(db,seo,builtins())
        db.flush()
        for row in db.scalars(select(Record).where(Record.module=='translations')):
            d=row.data;translated=reviewed.get(d.get('sourceHash')) or reviewed.get(d.get('source'))
            if not translated:continue
            if not valid_translation(d.get('source',''),translated):raise ValueError('Review failed URL/language validation: '+row.id)
            if row.status=='已翻译'and d.get('translation')==translated:continue
            row.data={**d,'translation':translated,'translatedHash':d['sourceHash'],'manual':True,'error':'','nextAttempt':''};row.status='已翻译';row.version+=1;done+=1
        db.flush();reuse_translations(db);enqueue_invalidation(db,'page-content');enqueue_invalidation(db,'translations');db.commit()
    flush_invalidations();print(json.dumps({'reviewed':done,'pages':2}))

if __name__=='__main__':publish()
