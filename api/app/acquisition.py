"""Anonymous first-touch campaign attribution, independent of paid placements."""
import re
from collections import defaultdict
from urllib.parse import urlsplit


def clean(value):
    value=str(value or '').strip()[:120]
    if re.search(r'[\x00-\x1f\x7f]|https?://|sk-[A-Za-z0-9]|bearer\s|(?:token|password|secret|key)=|@',value,re.I):
        return ''
    return value


def entry(body, path):
    source={key:clean(getattr(body,key,'')) for key in ['utmSource','utmMedium','utmCampaign','utmContent']}
    value=urlsplit(body.entryPath or path).path
    if not value.startswith('/') or value.startswith('//') or re.match(r'^/(?:en/)?(?:auth|account|admin|publisher|api)(?:/|$)',value):
        value=path
    source['entryPath']=value[:500]
    return source


def summarize(rows):
    buckets=defaultdict(list)
    for row in rows:
        data=row.attribution or {}
        buckets[(data.get('utmSource') or row.referrer or '直接访问',data.get('utmMedium',''),data.get('utmCampaign',''))].append(row)
    result=[]
    for (source,medium,campaign),events in buckets.items():
        visits=[r for r in events if r.kind=='pageview']
        started={r.session_id for r in events if r.kind=='test_start'}
        completed={r.session_id for r in events if r.kind=='test_complete'}
        result.append(dict(source=source,medium=medium,campaign=campaign,pageviews=len(visits),
            visitors=len({r.visitor for r in visits}),sessions=len({r.session_id for r in visits}),
            testStarts=len(started),testCompletes=len(completed),outbound=sum(r.kind=='outbound' for r in events),
            completionRate=round(len(completed & started)/len(started)*100,2)if started else None))
    return sorted(result,key=lambda r:(-r['sessions'],-r['testStarts']))
