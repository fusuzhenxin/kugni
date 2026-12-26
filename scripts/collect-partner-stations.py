"""Collect five explicitly requested public catalogs, without accounts or model calls.

Run enrollment separately after reviewing the generated manifest. Later updates use
the normal database-backed station sync tasks and the same production adapters.
"""
import argparse
import hashlib
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urljoin

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'api'))

from app.catalog import MODULES
from app.models import now
from app.station_pricing import fetch_pricing
from app.station_sources import PublicSource, announcements, channels

SITES = [
    ('fuelapi', 'Fuel API', 'https://fuelapi.top', 'New API 公开报价', None,
     '/pricing', '', 'https://biomfuel.top/assets/logo.b81b40a5.png'),
    ('nftai', 'NFTAI', 'https://nftai.fun', 'NFTAI 公开报价', 'NFTAI 公开渠道状态',
     '/pricing.html', '/status.html', '/logo.svg'),
    ('buytoken', 'BuyToken', 'https://buytoken.work', 'BuyToken 公开报价', 'BuyToken 公开渠道状态',
     '/pricing', '/console/status', '/assets/favicon.svg'),
    ('zhenapi', '真API', 'https://zhenapi.ai', 'Sub2API 人民币公开报价', '真API 公开渠道状态',
     '/pricing', '/status', '/'),
    ('codecat', 'Codecat', 'https://codecat.fun', 'Sub2API 人民币公开报价', 'Codecat 公开渠道状态',
     '/pricing', '/status', '/logo.svg'),
]


def collect(site):
    slug, name, base, price_adapter, status_adapter, pricing_path, status_path, icon_path = site
    cfg = dict(sourceBaseUrl=base, pricingAdapter=price_adapter, interval=1440, priceCurrency='未确认')
    client = PublicSource()
    pricing = fetch_pricing(client, cfg)
    snapshot = {'pricing': pricing}
    if status_adapter:
        snapshot['channels'] = channels(client, {**cfg, 'statusAdapter': status_adapter})
    else:
        snapshot['notices'], snapshot['noticeWarnings'] = announcements(client, base)
    model_options = next(f['options'] for f in MODULES['stations']['fields'] if f['key'] == 'models')
    models = []
    for label in model_options:
        if any(label.casefold() in model.casefold() for model in pricing['modelIds']): models.append(label)
    summary = (f'{name} 提供多模型 API 接入，公开价格页可查询具体型号、分组与计费说明。'
               + ('本站同步其公开渠道监测，便于结合状态历史核对服务表现。' if status_adapter else '本站同步其公开模型报价和站点公告。'))
    english_name = 'ZhenAPI' if slug == 'zhenapi' else name
    english_summary = (f'{english_name} provides multi-model API access with a public catalog of model IDs, groups and prices. '
                       + ('Kugni also imports provider-published channel observations and history.' if status_adapter else 'Kugni imports its public model prices and announcements.'))
    desc = summary + '\n\n' + (
        '报价按官网披露的币种和计费单位展示；输入、输出和缓存分别记录。涉及长上下文、分时定价、图片视频规格或订阅条件时，保留来源条件，不把最低展示价当作所有请求的统一价格。'
        '\n\n渠道状态来自站方公开监测，代表来源页面的观测结果，与 Kugni 使用独立 Key 的实测报告分别展示。具体模型可用范围、账户分组和最终扣费以官网控制台为准。'
        if status_adapter else
        '公开报价采用官网的额度与币种配置核对单价，型号与分组同步更新。公告来自官网公开接口，内容和发布时间以站方原文为准。'
        '\n\n渠道监测接口要求登录，当前未将其视为公开可用数据，也不以报价存在推断渠道正常。实际可调用型号、账户权益和扣费请以官网控制台为准。')
    english_desc = english_summary + '\n\nPublished input, output and cache prices retain their currency and billing units. Context tiers, time windows, media specifications and subscription restrictions are preserved rather than presented as universal token prices.\n\nProvider observations are separate from independent Kugni API-key tests. Consult the provider console for account-specific access and final charges.'
    asset = ROOT / 'shared/station-icons/public-stations' / ('public-fuelapi-brand.webp' if slug == 'fuelapi' else f'public-{slug}.webp')
    item = dict(slug=slug, name=name, englishName=english_name, domain=base, registerUrl=base + '/',
                kind='商业站', category='newly-listed', categories=['newly-listed'],
                summary=summary, englishSummary=english_summary, description=desc, englishDescription=english_desc,
                models=models, tags=['公开报价'], listBenefit='公开报价 · 渠道监测' if status_adapter else '公开报价 · 站点公告',
                englishBenefit='Public pricing · Channel monitoring' if status_adapter else 'Public pricing · Announcements',
                seoTitle=f'{name} API 中转站：模型报价、分组价格与' + ('渠道状态' if status_adapter else '站点公告'),
                englishTitle=f'{english_name} API: Model Pricing, Groups and Service Information',
                seoDescription=summary, englishSEODescription=english_summary,
                sourceDate=now().date().isoformat(), logo='/uploads/public-stations/' + asset.name,
                logoSha256=hashlib.sha256(asset.read_bytes()).hexdigest(), logoSource=urljoin(base + '/', icon_path),
                references=[dict(url=base + pricing_path, note='官网公开型号、报价与品牌图标'),
                            *([dict(url=base + status_path, note='官网渠道状态与历史时间桶')] if status_path else [])],
                stationFields=dict(pricingUrl=base + pricing_path, **({'statusUrl': base + status_path} if status_path else {})),
                datasets=['模型与报价', '渠道状态'] if status_adapter else ['站点公告', '模型与报价'],
                collectionConfig=dict(pricingAdapter=price_adapter, **({'statusAdapter': status_adapter} if status_adapter else {})),
                dailyTime='06:40', snapshot=snapshot)
    if not status_adapter: item['collectionNote'] = '渠道状态接口要求登录（HTTP 401），仅同步公开报价与公告。'
    return item


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / 'shared/partner-stations-20261215.json')
    args = parser.parse_args()
    with ThreadPoolExecutor(max_workers=5) as pool: items = list(pool.map(collect, SITES))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(dict(batch='partner-stations-20261215', items=items), ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps([dict(slug=i['slug'], models=i['snapshot']['pricing']['modelCount'],
                           quotes=len(i['snapshot']['pricing']['rows']),
                           channels=len(i['snapshot'].get('channels', {}).get('channels', [])),
                           notices=len(i['snapshot'].get('notices', []))) for i in items]))
