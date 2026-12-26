"""Idempotently publish the authored guide pack and its reviewed English text."""
import sys,json,hashlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'api'))
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Record,now
from app.localization import sync_record,builtins
from app.cache import enqueue_invalidation,flush_invalidations

def publish():
    output=[]
    with SessionLocal()as db:
        for guide in json.loads((ROOT/'shared/original-guides-20261211.json').read_text(encoding='utf-8')):
            row=db.scalar(select(Record).where(Record.module=='articles',Record.slug==guide['slug']))
            if row and row.data.get('_authoredBodyHash')!=hashlib.sha256(str(row.data.get('body','')).encode()).hexdigest():
                output.append({'slug':guide['slug'],'status':'preserved editorial changes'});continue
            if not row:
                row=Record(module='articles',slug=guide['slug'],name=guide['name'],status='已发布');db.add(row)
            row.name,row.status=guide['name'],'已发布'
            row.data={**(row.data or {}),'type':guide['type'],'summary':guide['summary'],'body':guide['body'],'cover':guide['cover'],
                'author':'KUGNI 编辑部','published':'2026-12-11','seoTitle':guide['name'],'seoDescription':guide['summary'],
                '_authoredBodyHash':hashlib.sha256(guide['body'].encode()).hexdigest()}
            db.flush();sync_record(db,row,builtins());db.flush()
            reviewed={guide['name']:guide['englishName'],guide['summary']:guide['englishSummary'],guide['body']:guide['englishBody']}
            for tr in db.scalars(select(Record).where(Record.module=='translations',Record.data['recordId'].as_string()==row.id)):
                text=reviewed.get(tr.data.get('source'))
                if text:
                    tr.data={**tr.data,'translation':text,'translatedHash':tr.data['sourceHash'],'manual':True,'error':'','nextAttempt':''};tr.status='已翻译';tr.version+=1
            output.append({'slug':guide['slug'],'status':'published'})
        enqueue_invalidation(db,'articles');enqueue_invalidation(db,'translations');db.commit()
    flush_invalidations()
    print(json.dumps(output,ensure_ascii=False))

if __name__=='__main__':publish()
