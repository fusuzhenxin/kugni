"""Discover active charity-directory entries and verify public provider metadata.

Writes a research report only; importing reviewed descriptions is a separate step.
No registration, login, model calls or access-verification bypass is performed.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
from pathlib import Path
import re
import sys
from urllib.parse import parse_qs, urlencode, urljoin, urlparse, urlunparse

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'api'))

from bs4 import BeautifulSoup
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Record
from app.station_sources import PublicSource, announcements, channels, plain
from app.station_pricing import fetch_pricing

DIRECTORY = 'https://baipiao.org/charity/'
TRACKING = {'aff', 'aff_code', 'code', 'ref', 'invite', 'referral', 'i', 'invite_code'}


def clean_entry(value):
    parsed = urlparse(urljoin(DIRECTORY, value))
    if parsed.hostname == 'baipiao.org' and parsed.path == '/go.html':
        value = parse_qs(parsed.query).get('u', [''])[0]
        parsed = urlparse(value)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
        return None
    query = [(k, v) for k, values in parse_qs(parsed.query).items()
             if k.lower() not in TRACKING and not k.lower().startswith('utm_') for v in values]
    path = '/' if re.fullmatch(r'/(?:i|r)/[^/]+/?', parsed.path) else parsed.path
    return urlunparse(parsed._replace(path=path, query=urlencode(query), fragment=''))


class CachedSource(PublicSource):
    def __init__(self):
        super().__init__()
        self.responses = {}

    def get(self, url):
        if url not in self.responses:
            self.responses[url] = super().get(url)
        return self.responses[url]


def discover(html):
    soup, items = BeautifulSoup(html, 'html.parser'), []
    for card in soup.select('.ccard[data-slug]'):
        name = card.select_one('a.cname[href]')
        if not name:
            continue
        links = [{'url': clean_entry(a['href']), 'label': a.get_text(' ', strip=True)}
                 for a in card.select('.cchannels a[href]')]
        links = [a for a in links if a['url']]
        item = {'slug': name['href'].strip('/').split('/')[-1], 'name': name.get_text(' ', strip=True),
                'directoryUrl': urljoin(DIRECTORY, name['href']), 'directoryStatus': card.get('data-status'),
                'directoryVotesHint': int(card.get('data-vote-count') or 0), 'links': links,
                'directorySummary': (card.select_one('.csum').get_text(' ', strip=True) if card.select_one('.csum') else '')}
        if item['directoryStatus'] != 'active':
            item['decision'] = 'excluded-by-directory-status'
        elif not links:
            item['decision'] = 'no-https-entry'
        items.append(item)
    return items


def inspect(item, output):
    result, client = dict(item), CachedSource()
    first = item['links'][0]['url']
    parsed = urlparse(first)
    base = urlunparse(parsed._replace(path='', params='', query='', fragment=''))
    result['domain'], result['entry'] = base, first
    errors, snapshot = {}, {}
    try:
        html = client.text(base + '/')
        (output / (item['slug'] + '-home.html')).write_text(html, encoding='utf-8')
        soup = BeautifulSoup(html, 'html.parser')
        result['title'] = soup.title.get_text(' ', strip=True) if soup.title else ''
        result['icons'] = [urljoin(base, i['href']) for i in soup.select('link[rel*=icon][href]')]
        result['homeText'] = plain(html)[:12000]
    except Exception as error:
        errors['home'] = type(error).__name__ + ': ' + str(error)[:250]
    cfg = {'sourceBaseUrl': base, 'priceCurrency': '未确认', 'interval': 1440}
    try:
        status = client.get(base + '/api/status')
        data = status.get('data')
        if status.get('success') is not True or not isinstance(data, dict) or not data.get('system_name'):
            raise ValueError('No identified public New API configuration')
        result['publicConfig'] = {k:v for k,v in data.items() if k in [
            'system_name','logo','checkin_enabled','CheckinEnabled','register_enabled','RegisterEnabled',
            'password_register_enabled','linuxdo_oauth','linuxdo_minimum_trust_level','github_oauth',
            'quota_display_type','quota_per_unit','top_up_link','enable_online_topup','online_top_up',
            'aff_quota','quota_for_new_user','checkin_min_quota','checkin_max_quota']}
        snapshot['pricing'] = fetch_pricing(client, cfg)
        if not snapshot['pricing']['modelCount']:
            raise ValueError('No public models')
        snapshot['notices'], result['noticeWarnings'] = announcements(client, base)
        try:
            snapshot['channels'] = channels(client, cfg)
        except Exception as error:
            errors['channels'] = type(error).__name__
        result['decision'] = 'public-catalog-verified'
    except Exception as error:
        errors['metadata'] = type(error).__name__ + ': ' + str(error)[:250]
        result['decision'] = 'needs-review'
    result['errors'] = errors
    result['snapshot'] = snapshot
    (output / (item['slug'] + '-public-responses.json')).write_text(
        json.dumps(client.responses, ensure_ascii=False, indent=2), encoding='utf-8')
    (output / (item['slug'] + '-review.json')).write_text(
        json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--min-attention', type=int, default=20,
                        help='Directory metadata hint for discovery priority, never own-site votes or traffic')
    parser.add_argument('--limit', type=int, default=15)
    args = parser.parse_args()
    if not 1 <= args.limit <= 100 or args.min_attention < 0:
        parser.error('Invalid selection limits')
    args.output.mkdir(parents=True, exist_ok=True)
    html = PublicSource().text(DIRECTORY)
    (args.output / 'directory.html').write_text(html, encoding='utf-8')
    items = discover(html)
    with SessionLocal() as db:
        known = {(urlparse(r.data.get(key, '') or '').hostname or '').removeprefix('www.')
                 for r in db.scalars(select(Record).where(Record.module == 'stations'))
                 for key in ['domain', 'registerUrl', 'apiBase', 'source']}
    candidates = []
    for item in items:
        if item.get('decision'):
            continue
        if (urlparse(item['links'][0]['url']).hostname or '').removeprefix('www.') in known:
            item['decision'] = 'already-enrolled'
        elif item['directoryVotesHint'] >= args.min_attention:
            candidates.append(item)
        else:
            item['decision'] = 'lower-discovery-priority'
    selected = sorted(candidates, key=lambda i: i['directoryVotesHint'], reverse=True)[:args.limit]
    report = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = [pool.submit(inspect, item, args.output) for item in selected]
        for future in as_completed(jobs):
            item = future.result()
            report.append(item)
            print(json.dumps({'name':item['name'], 'domain':item['domain'], 'decision':item['decision'],
                              'models':item.get('snapshot',{}).get('pricing',{}).get('modelCount'),
                              'notices':len(item.get('snapshot',{}).get('notices',[])), 'errors':item['errors']}, ensure_ascii=False), flush=True)
    (args.output / 'directory-selection.json').write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding='utf-8')
    (args.output / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'directoryTotal':len(items), 'active':sum(i['directoryStatus']=='active' for i in items),
                      'inspected':len(report), 'verifiedCatalogs':sum(i['decision']=='public-catalog-verified' for i in report)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
