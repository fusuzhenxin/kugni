"""Public free-resource catalog and a bounded, fixed-origin source adapter."""
import json
import re
from datetime import date, timedelta
from urllib.parse import urlparse

import httpx
from fastapi import HTTPException
from sqlalchemy import select

from .cache import enqueue_invalidation
from .models import Record, now

SOURCE = 'ai-deals-aggregator'
ORIGIN = 'https://buguoshixc.github.io/ai-deals-aggregator/'
SOURCE_URL = ORIGIN + 'assets/data/offers.json'
KINDS = {'deals': '免费羊毛', 'giveaways': '免费抽奖', 'redeem-codes': '免费兑换码'}
PATHS = {'deals': '/free-resources', 'giveaways': '/free-resources/giveaways', 'redeem-codes': '/free-resources/redeem-codes'}
CATEGORIES = ['每日福利', '每月福利', '新人福利', '学生与教育', '免费 API', '免费试用', '开发与工具', '其他免费资源']


def safe_url(value):
    if not isinstance(value, str) or len(value) > 2000: return ''
    try:
        p = urlparse(value)
        return value if p.scheme in ['https', 'http'] and p.hostname and not p.username and not p.password else ''
    except ValueError:
        return ''


def text(value, limit=5000):
    return value.strip()[:limit] if isinstance(value, str) else ''


def eligible(row):
    if row.get('type') != 'deal': return False
    benefits = row.get('benefitType') if isinstance(row.get('benefitType'), list) else []
    return row.get('pricingModel') in ['free', 'freemium', 'credits', 'trial'] or any(isinstance(b, str) and b.startswith('free_') for b in benefits)


def category(row):
    content = ' '.join(text(row.get(k)) for k in ['title', 'discountInfo', 'validity'])
    # A daily API rate limit is not a daily sign-in/claim promotion.
    if re.search(r'(?:每日|每天).{0,18}(?:签到|领取|赠|免费额度|活动积分)|daily (?:bonus|reward|check.?in)', content, re.I): return '每日福利'
    if any(v in (row.get('audience') or []) for v in ['student', 'educator', 'education']): return '学生与教育'
    if re.search(r'每月|monthly|per month', content, re.I): return '每月福利'
    if (row.get('eligibilityDetail') or {}).get('newUserOnly') or re.search(r'新用户|新人|首次|new user', content, re.I): return '新人福利'
    if row.get('category') == 'API服务' or any(v in (row.get('benefitType') or []) for v in ['free_api', 'free_credits']): return '免费 API'
    if row.get('pricingModel') == 'trial': return '免费试用'
    if row.get('category') in ['编程开发', '办公效率', '智能体']: return '开发与工具'
    return '其他免费资源'


def normalize_payload(payload):
    if not isinstance(payload, dict) or not isinstance(payload.get('deals'), list):
        raise ValueError('免费资源来源数据结构变化，保留上次数据')
    raw = payload['deals']
    if not 1 <= len(raw) <= 5000 or payload.get('count') != len(raw):
        raise ValueError('免费资源来源数量不完整，保留上次数据')
    seen, result = set(), []
    for row in raw:
        if not isinstance(row, dict): raise ValueError('来源条目格式无效')
        identity = row.get('id')
        if not isinstance(identity, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,100}', identity) or identity in seen:
            raise ValueError('来源标识缺失或重复，保留上次数据')
        seen.add(identity)
        if not eligible(row): continue
        name, target = text(row.get('title'), 240), safe_url(row.get('url'))
        if not name or not target: raise ValueError('免费资源缺少名称或有效领取地址')
        expires = row.get('expiresAt') or ''
        if expires:
            try: expires = date.fromisoformat(expires).isoformat()
            except (TypeError, ValueError): raise ValueError('来源截止日期格式变化，保留上次数据')
        conditions = text(row.get('eligibility'))
        requirements = row.get('claimRequirements') or {}
        if isinstance(requirements, dict):
            labels = [label for key, label in [('accountRequired', '需注册账号'), ('manualApplication', '需手动申请'), ('paymentMethodRequired', '需绑定支付方式')] if requirements.get(key) is True]
            if labels: conditions += ('；' if conditions else '') + '、'.join(labels)
        result.append(dict(sourceId=identity, source=SOURCE, resourceKind='deals', resourceCategory=category(row),
                           name=name, vendor=text(row.get('vendor'), 100), url=target,
                           summary=text(row.get('description')), benefit=text(row.get('discountInfo')),
                           eligibility=conditions, validity=text(row.get('validity')), expires=expires,
                           region=row.get('region') if row.get('region') in ['cn', 'global'] else '',
                           sourceUrl=ORIGIN + 'deal/' + identity + '/', officialSourceUrl=safe_url(row.get('sourceUrl')),
                           sourceName=text(row.get('source'), 100), sourceUpdatedAt=text(row.get('lastSeen'), 40),
                           sourceVerified=row.get('verified') is True, sort=0))
    if not result: raise ValueError('来源没有完整免费条目，保留上次数据')
    return result


def fetch_offers():
    with httpx.Client(timeout=30, follow_redirects=False, headers={'User-Agent': 'KugniCatalog/1.0 (+https://www.kugni.com)'}) as client:
        with client.stream('GET', SOURCE_URL) as response:
            response.raise_for_status()
            if response.is_redirect: raise ValueError('免费资源来源跳转，保留上次数据')
            body = bytearray()
            for chunk in response.iter_bytes():
                body.extend(chunk)
                if len(body) > 8_000_000: raise ValueError('免费资源响应超过大小限制')
    from .free_resource_images import collect_images
    return collect_images(normalize_payload(json.loads(body)))


def publish_offers(db, items, preserve=True):
    from .collection import upsert_catalog
    stamp, seen, created, changed = now().isoformat(), set(), 0, 0
    for value in items:
        identity = 'ai-deals-' + value['sourceId']
        seen.add(identity)
        existing = db.scalar(select(Record).where(Record.module == 'free-resources', Record.slug == identity))
        if existing and existing.data.get('_sourceDeleted'): continue
        # A temporary image error must not wipe an already downloaded image.
        if existing and not value.get('image') and existing.data.get('image'):
            value = {**value, 'image': existing.data['image']}
        added = upsert_catalog(db, 'free-resources', identity, value['name'], {**value, 'collectedAt': stamp}, preserve)
        created += int(added); changed += int(not added)
    for row in db.scalars(select(Record).where(Record.module == 'free-resources')):
        if row.data.get('source') == SOURCE and row.slug not in seen and 'status' not in row.data.get('_manualFields', []):
            row.status = '来源已移除'
    enqueue_invalidation(db, 'free-resources')
    return created, changed


def validate(data):
    from .free_resource_images import local_image
    if data.get('image') and not local_image(data['image']): raise HTTPException(422, '图片请使用本地上传素材')
    if data.get('resourceKind') not in KINDS: raise HTTPException(422, '请选择免费羊毛、抽奖或兑换码')
    if data.get('resourceCategory') not in CATEGORIES: raise HTTPException(422, '请选择资源分类')
    if data.get('status') not in ['已发布', '草稿', '已结束', '来源已移除']: raise HTTPException(422, '请选择有效展示状态')
    if not safe_url(data.get('url')): raise HTTPException(422, '请填写有效领取地址')
    if data.get('resourceKind') == 'redeem-codes' and not text(data.get('code')): raise HTTPException(422, '请填写公开兑换码')
    for key in ['expires', 'starts']:
        if data.get(key):
            try: date.fromisoformat(data[key])
            except (TypeError, ValueError): raise HTTPException(422, '活动日期需使用 YYYY-MM-DD 格式')
    if data.get('starts') and data.get('expires') and data['starts'] > data['expires']:
        raise HTTPException(422, '截止日期不能早于开始日期')


def public_resources(db, kind):
    if kind not in KINDS: raise HTTPException(422, '资源类型无效')
    today = (now() + timedelta(hours=8)).date().isoformat()
    records = list(db.scalars(select(Record).where(Record.module == 'free-resources', Record.status.in_(['已发布', '已结束']))))
    items = []
    allowed = ['vendor', 'resourceKind', 'resourceCategory', 'summary', 'benefit', 'eligibility', 'validity', 'url', 'code',
               'expires', 'starts', 'region', 'sourceUrl', 'officialSourceUrl', 'sourceName', 'sourceUpdatedAt', 'collectedAt', 'sort']
    from .free_resource_images import local_image
    for row in records:
        d = row.data
        if d.get('resourceKind') != kind: continue
        if d.get('starts') and d['starts'] > today: continue
        target = safe_url(d.get('url'))
        if not target: continue
        ended = row.status == '已结束' or bool(d.get('expires') and d['expires'] < today)
        items.append({'id': row.id, 'name': row.name, 'slug': row.slug, 'status': '已结束' if ended else '已发布',
                      **{k: d.get(k, '') for k in allowed}, 'url': target, 'sourceUrl': safe_url(d.get('sourceUrl')),
                      'image': local_image(d.get('image')), 'updated': row.updated_at.isoformat()})
    def sort_weight(row):
        try: return float(row.get('sort') or 0)
        except (TypeError, ValueError): return 0
    items.sort(key=lambda r: (-sort_weight(r), CATEGORIES.index(r['resourceCategory']) if r.get('resourceCategory') in CATEGORIES else len(CATEGORIES), r['name'], r['id']))
    return {'kind': kind, 'items': items, 'total': len(items), 'updatedAt': max((r.get('collectedAt') or r['updated'] for r in items), default=None)}


def seed_resources(db):
    """Opt-in daily task is seeded disabled; operators control when to collect."""
    identity = 'free-resource-collection'
    if not db.get(Record, identity):
        db.add(Record(id=identity, module='collection-tasks', name='免费羊毛资料更新', status='停用',
                      data={'name': '免费羊毛资料更新', 'datasets': ['免费羊毛'], 'schedule': '每日定时',
                            'dailyTime': '04:20', 'timezone': 'Asia/Shanghai', 'syncMode': '保留人工修改', 'status': '停用'}))
