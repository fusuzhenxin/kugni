"""Advertising control panel, non-mutating preview, attribution and redirects."""
import csv
import hashlib
import hmac
import io
import json
import re
from collections import Counter, defaultdict
from datetime import timedelta, timezone
from decimal import Decimal, InvalidOperation
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import advertising_service as policy
from .catalog import module
from .config import settings
from .db import get_db
from .models import AdTrafficEvent, Record, Role, User, now, uid
from .security import check_permission, origin_guard, rate_limit, require_user
from .serialization import record_json

router = APIRouter(tags=['广告投放与排期'])


def access(db, user, key='campaigns', action='read'):
    role = db.get(Role, user.role_id)
    key = {'campaigns': 'p-campaigns', 'orders': 'p-orders'}.get(key, key) if role.surface == 'publisher' else key
    check_permission(db, user, module(key), action)
    return role


def owned(db, user, key='campaigns', action='read'):
    role = access(db, user, key, action)
    query = select(Record).where(Record.module == key)
    if role.scope == 'own' or role.surface == 'publisher': query = query.where(Record.owner_id == user.id)
    return query


def entity(db, user, id, key='campaigns', action='view'):
    row = db.scalar(owned(db, user, key, action).where(Record.id == id).with_for_update())
    if not row: raise HTTPException(404, '记录不存在或不在你的数据范围内')
    return row


def audit(db, user, action, row, data=None):
    from .admin_service import audit as log
    log(db, user, action, module('campaigns' if row.module == 'campaigns' else 'orders'), row.id, data)


def ad_json(db, row):
    result = record_json(row)
    result.update(placement=policy.placement_code(db, row.data.get('placement')), displayStatus=policy.state(row), domain=policy.host(row.data.get('target', '')))
    return result


class Values(BaseModel):
    values: dict = Field(default_factory=dict)


@router.get('/public/advertising/')
def public_config(response: Response, db: Session = Depends(get_db)):
    response.headers['Cache-Control'] = 'no-store'
    return policy.public_config(db)


@router.get('/admin/advertising/')
def workspace(q: str = '', position: str = '', status: str = '', user: User = Depends(require_user), db: Session = Depends(get_db)):
    rows = list(db.scalars(owned(db, user)))
    at = policy.clock()
    summary = Counter(policy.state(r, at) for r in rows)
    summary['在投'] = sum(policy.active(r, at) for r in rows)
    reservations = list(db.scalars(select(Record).where(Record.module == 'campaigns', Record.status.in_(policy.RESERVED))))
    slots = []
    for code, (label, capacity) in policy.POSITIONS.items():
        used = 0
        for row in reservations:
            try: start, end = policy.interval(row.data)
            except HTTPException: continue
            if not policy.paused(row) and start <= at < end and code in policy.positions(db, row.data.get('placement')): used += 1
        slots.append(dict(code=code, name=label, capacity=capacity, used=used, remaining=max(0, capacity-used) if capacity is not None else None))
    filtered = [r for r in rows if (not q or q.lower() in (r.name + ' ' + r.data.get('target', '')).lower()) and (not position or position == policy.placement_code(db, r.data.get('placement')) or position in policy.positions(db, r.data.get('placement'))) and (not status or policy.state(r) == status or (status == '在投' and policy.active(r)))]
    events = list(db.scalars(select(AdTrafficEvent).where(AdTrafficEvent.campaign_id.in_([r.id for r in filtered])))) if filtered else []
    counts = Counter((e.campaign_id, e.kind) for e in events)
    items = []
    for r in sorted(filtered, key=lambda x: x.created_at, reverse=True):
        impressions, clicks = counts[r.id, 'impression'], counts[r.id, 'click']
        items.append(dict(**ad_json(db, r), impressions=impressions, clicks=clicks, ctr=round(clicks*100/impressions, 2) if impressions else 0))
    expiring = []
    for row in rows:
        try: _, end = policy.interval(row.data)
        except HTTPException: continue
        if not policy.paused(row) and row.status == '投放中' and at < end <= at+timedelta(days=7): expiring.append(ad_json(db, row))
    return dict(items=items, summary=dict(summary), slots=slots, expiring=expiring, positions=policy.LABELS, today=at.date().isoformat())


@router.post('/admin/advertising/check/')
def check(body: Values, user: User = Depends(require_user), db: Session = Depends(get_db)):
    access(db, user)
    data = dict(body.values)
    exclude = data.pop('id', None)
    if exclude: entity(db, user, exclude)
    result = policy.validate(db, data, exclude)
    station = policy.station_for(db, result['target']) if result['placement'] == 'rank_top' else None
    return dict(ok=True, positions=list(policy.positions(db, result['placement'])), values=result, station=record_json(station) if station else None)


class Bulk(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=100)
    action: str = Field(pattern='^(pause|resume)$')


def toggle(db, user, row, action):
    if row.status not in ['投放中', '已暂停']: raise HTTPException(409, '仅已安排投放的广告可暂停或恢复')
    data = {**row.data, 'name': row.name, 'paused': action == 'pause'}
    if action == 'resume': policy.validate(db, data, row.id)
    row.status = '已暂停' if action == 'pause' else '投放中'
    row.data = data
    row.version += 1
    audit(db, user, action, row)


@router.post('/admin/advertising/bulk/')
def bulk(body: Bulk, user: User = Depends(require_user), db: Session = Depends(get_db)):
    access(db, user, action='bulk' + body.action.title())
    results = []
    for id in dict.fromkeys(body.ids):
        try:
            with db.begin_nested():
                row = entity(db, user, id, action=body.action)
                toggle(db, user, row, body.action)
            results.append(dict(id=id, ok=True))
        except HTTPException as e: results.append(dict(id=id, ok=False, error=e.detail))
    db.commit()
    return dict(results=results)


def money(value):
    try:
        amount = Decimal(str(value))
        if not amount.is_finite() or amount < 0 or amount > 100000000 or amount.as_tuple().exponent < -2: raise ValueError()
        return int(amount * 100)
    except (InvalidOperation, ValueError, TypeError): raise HTTPException(422, '金额须为非负数，最多两位小数')


def order_json(db, row):
    ad = db.get(Record, row.data.get('campaignId')) if row.data.get('campaignId') else None
    return {**record_json(row), 'campaignName': ad.name if ad else '', 'campaignState': policy.state(ad) if ad else '', 'transactions': [record_json(t) for t in db.scalars(select(Record).where(Record.module == 'ad-transactions', Record.data['orderId'].as_string() == row.id))]}


@router.get('/admin/advertising/orders/')
def orders(user: User = Depends(require_user), db: Session = Depends(get_db)):
    return dict(items=[order_json(db, r) for r in db.scalars(owned(db, user, 'orders').order_by(Record.created_at.desc()))])


@router.post('/admin/advertising/orders/')
def save_order(body: Values, user: User = Depends(require_user), db: Session = Depends(get_db)):
    values = dict(body.values)
    id = values.pop('id', None)
    access(db, user, 'orders', 'edit' if id else 'create')
    row = entity(db, user, id, 'orders', 'edit') if id else Record(id=uid(), module='orders', name='KG' + policy.clock().strftime('%Y%m%d') + uid()[:8].upper(), owner_id=user.id, status='待付款', data={})
    if row.status not in ['待付款', '草稿']: raise HTTPException(409, '已收款订单请使用退款或续费流程')
    allowed = {'advertiser', 'contact', 'placement', 'start', 'end', 'amount', 'note', 'name', 'description', 'body', 'creative', 'target', 'ownerId', 'campaignId'}
    if set(values) - allowed: raise HTTPException(422, '订单含不支持的字段')
    data = {**row.data, **values}
    if not str(data.get('advertiser', '')).strip() or not str(data.get('contact', '')).strip(): raise HTTPException(422, '请填写广告主和联系方式')
    policy.interval(data)
    if policy.placement_code(db, data.get('placement')) not in policy.LABELS: raise HTTPException(422, '请选择投放位置')
    money(data.get('amount'))
    if data.get('campaignId'):
        campaign = entity(db, user, data['campaignId'])
        row.owner_id = campaign.owner_id
    if data.get('ownerId'):
        owner = db.get(User, data['ownerId'])
        if not owner: raise HTTPException(422, '广告主账号不存在')
        row.owner_id = owner.id
    row.data = data
    db.add(row)
    audit(db, user, 'edit' if id else 'create', row)
    db.commit()
    return order_json(db, row)


class OrderAction(BaseModel):
    action: str = Field(pattern='^(receipt|refund|cancel|renew|preview|apply)$')
    reference: str = Field(default='', max_length=200)
    amount: str = ''
    token: str = ''
    start: str = ''
    end: str = ''


def deployment_plan(db, order):
    campaign = db.scalar(select(Record).where(Record.id == order.data['campaignId']).with_for_update()) if order.data.get('campaignId') else None
    if order.data.get('campaignId') and not campaign: raise HTTPException(409, '关联广告已删除，请重新建立投放订单')
    if campaign and campaign.module != 'campaigns': raise HTTPException(422, '关联广告无效')
    data = {**(campaign.data if campaign else {}), **{k: v for k, v in order.data.items() if k in ['name', 'placement', 'start', 'end', 'target', 'creative', 'description', 'body']}, 'paused': False}
    if campaign and not data.get('name'): data['name'] = campaign.name
    deployment = campaign
    if campaign and order.data.get('renewedFrom'):
        old_start, old_end = policy.interval(campaign.data)
        start, end = policy.interval(data)
        material = ['name', 'target', 'creative', 'description', 'body']
        unchanged = all(str(data.get(k) or '') == str((campaign.name if k == 'name' else campaign.data.get(k)) or '') for k in material)
        unchanged = unchanged and policy.placement_code(db, data.get('placement')) == policy.placement_code(db, campaign.data.get('placement'))
        if unchanged and start <= old_end and end >= old_start:
            # A contiguous renewal extends the existing reservation. Replacing
            # its start with the renewal start would prematurely hide the ad.
            data['start'] = min(start, old_start).date().isoformat()
            data['end'] = max(end, old_end).date().isoformat()
        else:
            # A separate future segment/material keeps today's campaign intact.
            deployment = None
    validated = policy.validate(db, data, deployment.id if deployment else None)
    raw = json.dumps([order.id, order.version, campaign.id if campaign else None, campaign.version if campaign else None, validated], ensure_ascii=False, sort_keys=True)
    token = hmac.new(settings().secret_key.encode(), raw.encode(), hashlib.sha256).hexdigest()
    return deployment, validated, token


@router.post('/admin/advertising/orders/{id}/action/')
def order_action(id: str, body: OrderAction, user: User = Depends(require_user), db: Session = Depends(get_db)):
    permission = {'receipt': 'confirmPayment', 'preview': 'apply'}.get(body.action, body.action)
    order = entity(db, user, id, 'orders', permission)
    if body.action in ['preview', 'apply']:
        if order.status != '已支付': raise HTTPException(409, '请先登记完整收款，再安排投放')
        if order.data.get('appliedAt'): raise HTTPException(409, '此订单已执行，请通过续费建立新订单')
        campaign, data, token = deployment_plan(db, order)
        if body.action == 'preview': return dict(values=data, token=token, positions=list(policy.positions(db, data['placement'])), campaignId=campaign.id if campaign else None)
        if not hmac.compare_digest(body.token, token): raise HTTPException(409, '投放安排已改变，请重新预览后执行')
        if not campaign:
            campaign = Record(id=uid(), module='campaigns', name=data['name'], owner_id=order.owner_id, data={})
            db.add(campaign)
        campaign.name, campaign.data, campaign.status = data['name'], data, '投放中'
        campaign.version = (campaign.version or 0) + 1
        order.data = {**order.data, 'campaignId': campaign.id, 'appliedAt': now().isoformat()}
    elif body.action == 'receipt':
        if order.status != '待付款': raise HTTPException(409, '仅待付款订单可登记收款')
        if len(body.reference.strip()) < 6: raise HTTPException(422, '请填写至少六位可核对的收款凭证编号')
        order.status = '已支付'
        order.data = {**order.data, 'paidAt': now().isoformat(), 'paymentReference': body.reference, 'receivedCents': money(order.data.get('amount'))}
        db.add(Record(module='ad-transactions', name='收款', status='已登记', owner_id=order.owner_id, data=dict(orderId=id, amountCents=money(order.data.get('amount')), reference=body.reference, operator=user.id)))
    elif body.action == 'refund':
        if order.status not in ['已支付', '部分退款']: raise HTTPException(409, '仅已支付订单可退款')
        cents = money(body.amount)
        refunded = order.data.get('refundedCents', 0)
        received = order.data.get('receivedCents', money(order.data.get('amount')))
        if not cents or cents + refunded > received or len(body.reference.strip()) < 6: raise HTTPException(422, '退款金额超出可退金额或凭证不足六位')
        if db.scalar(select(Record.id).where(Record.module == 'ad-transactions', Record.data['orderId'].as_string() == id, Record.data['reference'].as_string() == body.reference)):
            raise HTTPException(409, '该收退款凭证已登记，请勿重复操作')
        order.data = {**order.data, 'refundedCents': cents + refunded}
        order.status = '已退款' if cents + refunded == received else '部分退款'
        db.add(Record(module='ad-transactions', name='退款', status='已登记', owner_id=order.owner_id, data=dict(orderId=id, amountCents=cents, reference=body.reference, operator=user.id)))
    elif body.action == 'cancel':
        if order.status != '待付款': raise HTTPException(409, '已收款订单请走退款流程')
        order.status = '已关闭'
    elif body.action == 'renew':
        if order.status not in ['已支付', '部分退款']: raise HTTPException(409, '请选择已支付订单续费')
        data = {**order.data, 'start': body.start, 'end': body.end, 'amount': body.amount, 'renewedFrom': id}
        for key in ['appliedAt', 'paidAt', 'receivedCents', 'refundedCents', 'paymentReference']: data.pop(key, None)
        policy.interval(data)
        money(body.amount)
        renewed = Record(module='orders', owner_id=order.owner_id, name='KG' + policy.clock().strftime('%Y%m%d') + uid()[:8].upper(), status='待付款', data=data)
        db.add(renewed)
    order.version += 1
    audit(db, user, body.action, order)
    db.commit()
    return order_json(db, order)


@router.get('/admin/advertising/calendar/')
def calendar(month: str = Query(pattern=r'^\d{4}-\d{2}$'), user: User = Depends(require_user), db: Session = Depends(get_db)):
    own_ids = {r.id for r in db.scalars(owned(db, user))}
    rows = list(db.scalars(select(Record).where(Record.module == 'campaigns', Record.status.in_(policy.RESERVED))))
    try: start = policy.date_value(month + '-01', '月份')
    except HTTPException: raise HTTPException(422, '月份无效')
    days = []
    day = start
    while day.strftime('%Y-%m') == month:
        slots = []
        for code, (_, capacity) in policy.POSITIONS.items():
            matches = []
            for row in rows:
                if row.status not in policy.RESERVED or policy.paused(row) or code not in policy.positions(db, row.data.get('placement')): continue
                try: a, b = policy.interval(row.data)
                except HTTPException: continue
                if a <= day < b: matches.append(dict(id=row.id if row.id in own_ids else '', name=row.name if row.id in own_ids else '其他广告已预约'))
            slots.append(dict(code=code, capacity=capacity, used=len(matches), remaining=max(0, capacity-len(matches)) if capacity is not None else None, items=matches))
        days.append(dict(date=day.date().isoformat(), slots=slots))
        day += timedelta(days=1)
    return dict(days=days)


class Entry(BaseModel):
    campaignId: str | None = Field(default=None, max_length=64)
    stationId: str = Field(default='', max_length=64)
    position: str = Field(default='', pattern=r'^(home_sponsor|rank_top|sponsor|list_header|list_top|footer|directory)$')
    kind: str = Field(pattern='^(impression|detail|outbound)$')
    path: str = Field(max_length=500)
    visit: str = Field(min_length=16, max_length=64, pattern='^[a-zA-Z0-9_-]+$')
    visitor: str = Field(min_length=16, max_length=64, pattern='^[a-zA-Z0-9_-]+$')


def record_event(db, request, campaign, position, kind, path, visit, visitor, station=''):
    path = urlsplit(path).path
    if not path.startswith('/') or path.startswith('//') or len(path) > 500 or any(ord(c)<32 for c in path) or re.match(r'^/(?:en/)?(?:admin|publisher|auth|account)(?:/|$)', path): return
    identity = '|'.join([visit, campaign or station, position, kind])
    id = hashlib.sha256(identity.encode()).hexdigest()
    if db.get(AdTrafficEvent, id): return
    ua = request.headers.get('user-agent', '')
    traffic_type = 'automated' if re.search(r'bot|spider|crawler|headless|python|curl|wget|monitor|lighthouse', ua, re.I) else 'human'
    visitor_hash = hmac.new(settings().secret_key.encode(), visitor.encode(), hashlib.sha256).hexdigest()
    # A nested transaction also absorbs simultaneous duplicate beacon deliveries.
    from sqlalchemy.exc import IntegrityError
    try:
        with db.begin_nested():
            db.add(AdTrafficEvent(id=id, campaign_id=campaign, station_id=station, position=position, kind=kind, path=path, page_visit=visit, visitor=visitor_hash, traffic_type=traffic_type))
            db.flush()
    except IntegrityError: pass


@router.post('/public/advertising/events/')
def entry(body: Entry, request: Request, db: Session = Depends(get_db)):
    origin_guard(request)
    rate_limit(db, 'ad-events:' + (request.client.host if request.client else 'unknown'), 300, 60)
    if body.campaignId:
        row = db.get(Record, body.campaignId)
        if not row or not policy.active(row) or body.position not in policy.positions(db, row.data.get('placement')): raise HTTPException(404, '广告已下线')
        if body.kind != 'impression': raise HTTPException(422, '广告点击由跳转服务记录')
    elif body.kind == 'impression': raise HTTPException(422, '缺少广告入口')
    else:
        row = db.get(Record, body.stationId) or db.scalar(select(Record).where(Record.module == 'stations', Record.slug == body.stationId))
        if not row or row.module != 'stations' or row.status != '已收录': raise HTTPException(404, '站点不存在')
    record_event(db, request, body.campaignId, body.position, body.kind, body.path, body.visit, body.visitor, row.id if not body.campaignId else body.stationId)
    db.commit()
    return dict(ok=True)


@router.get('/go/{id}')
@router.get('/go/{id}/')
def go(id: str, request: Request, position: str = '', path: str = '/', visit: str = '', visitor: str = '', db: Session = Depends(get_db)):
    row = db.get(Record, id)
    if not row or not policy.active(row) or position not in policy.positions(db, row.data.get('placement')): raise HTTPException(404, '广告已下线或位置无效')
    target = row.data.get('target', '')
    if urlsplit(target).scheme not in ['http', 'https'] or not policy.host(target): raise HTTPException(404, '广告地址无效')
    if not any('prefetch' in request.headers.get(h, '').lower() for h in ['purpose', 'sec-purpose']) and re.fullmatch(r'[a-zA-Z0-9_-]{16,64}', visit) and re.fullmatch(r'[a-zA-Z0-9_-]{16,64}', visitor):
        rate_limit(db, 'ad-click:' + (request.client.host if request.client else 'unknown'), 120, 60)
        record_event(db, request, row.id, position, 'click', path, visit, visitor)
        db.commit()
    return RedirectResponse(target, status_code=302, headers={'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow'})


@router.get('/admin/advertising/statistics/')
def statistics(start: str, end: str, id: str = '', position: str = '', traffic: str = 'all', export: bool = False, user: User = Depends(require_user), db: Session = Depends(get_db)):
    role = access(db, user)
    a, b = policy.interval(dict(start=start, end=end))
    if b-a > timedelta(days=367): raise HTTPException(422, '最多查询一年')
    if traffic not in ['all', 'human', 'automated']: raise HTTPException(422, '流量筛选无效')
    if role.surface == 'publisher' and traffic != 'all': raise HTTPException(403, '站长仅提供汇总数据')
    ids = [r.id for r in db.scalars(owned(db, user))]
    if id and id not in ids: raise HTTPException(404, '广告不存在或不在你的范围内')
    query = select(AdTrafficEvent).where(AdTrafficEvent.created_at >= a.astimezone(timezone.utc).replace(tzinfo=None), AdTrafficEvent.created_at < b.astimezone(timezone.utc).replace(tzinfo=None))
    if role.surface == 'publisher' or role.scope == 'own': query = query.where(AdTrafficEvent.campaign_id.in_(ids))
    if id: query = query.where(AdTrafficEvent.campaign_id == id)
    if position: query = query.where(AdTrafficEvent.position == position)
    if traffic != 'all': query = query.where(AdTrafficEvent.traffic_type == traffic)
    events = list(db.scalars(query.order_by(AdTrafficEvent.created_at)))
    grouped = defaultdict(Counter)
    for event in events:
        date = (event.created_at+timedelta(hours=8)).date().isoformat()
        grouped[date, event.path, event.position, event.campaign_id or '', event.station_id][event.kind] += 1
    items = [dict(date=k[0], path=k[1], position=k[2], campaignId=k[3], stationId=k[4], impressions=v['impression'], clicks=v['click'], detail=v['detail'], outbound=v['outbound'], ctr=round(v['click']*100/v['impression'], 2) if v['impression'] else 0) for k, v in grouped.items()]
    if export:
        access(db, user, action='view')
        output = io.StringIO()
        writer = csv.DictWriter(output, fieldnames=['date', 'path', 'position', 'campaignId', 'stationId', 'impressions', 'clicks', 'detail', 'outbound', 'ctr'])
        writer.writeheader()
        writer.writerows(items)
        return Response('\ufeff'+output.getvalue(), media_type='text/csv', headers={'Content-Disposition': 'attachment; filename="advertising-statistics.csv"'})
    return dict(items=items, impressions=sum(e.kind=='impression' for e in events), clicks=sum(e.kind=='click' for e in events), detail=sum(e.kind=='detail' for e in events), outbound=sum(e.kind=='outbound' for e in events))
