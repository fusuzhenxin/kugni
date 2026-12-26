"""Round-based points lotteries with atomic entry, committed seeds and private prizes."""
import hashlib
import secrets
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from .cache import enqueue_invalidation
from .db import SessionLocal, get_db
from .member import award
from .models import Record, User, Wallet, now
from .security import decrypt, encrypt, require_user

router = APIRouter(tags=['免费抽奖'])
TIMES = ['startsAt', 'closesAt', 'drawAt', 'publishAt']
RULES = ['mode', 'prizeName', 'prizeValue', 'prizeCount', 'cost', 'perUserLimit', *TIMES, 'status']


def moment(value):
    try:
        parsed = datetime.fromisoformat(value)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=ZoneInfo('Asia/Shanghai'))
        return parsed.astimezone(UTC).replace(tzinfo=None)
    except (ValueError, TypeError):
        raise HTTPException(422, '请填写有效的北京时间日期和时刻')


def phase(row):
    if row.status in ['草稿', '已取消']: return row.status
    if row.status == '已开奖': return '已开奖' if now() >= moment(row.data['publishAt']) else '待公开'
    if now() < moment(row.data['startsAt']): return '未开始'
    return '报名进行中' if now() < moment(row.data['closesAt']) else '等待开奖'


def entries(db, round_id):
    return list(db.scalars(select(Record).where(Record.module == 'lottery-entries', Record.data['roundId'].as_string() == round_id).order_by(Record.created_at, Record.id)))


def validate_round(data, row=None):
    if row and row.status in ['已开奖', '已取消']:
        raise HTTPException(409, '已结算轮次不能编辑，请新建下一轮')
    for key, lower, upper in [('prizeCount', 1, 100), ('cost', 0, 100000), ('perUserLimit', 1, 100)]:
        try:
            value = float(data.get(key))
            if isinstance(data.get(key), bool) or not value.is_integer() or not lower <= value <= upper: raise ValueError()
            data[key] = int(value)
        except (ValueError, TypeError): raise HTTPException(422, key + '需要范围内的整数')
    times = [moment(data.get(key)) for key in TIMES]
    if not times[0] < times[1] <= times[2] <= times[3]:
        raise HTTPException(422, '时间顺序须为：报名开始 < 截止 ≤ 开奖 ≤ 公开')
    if row and row.data.get('totalTickets', 0) and (any(data.get(k) != row.data.get(k, row.status if k == 'status' else None) for k in RULES) or data.get('prizeCodes')):
        raise HTTPException(409, '已有参与记录，奖品、积分、时间和规则已锁定；停办请取消并退还积分')
    codes = [s.strip() for s in str(data.pop('prizeCodes', '') or '').splitlines() if s.strip()]
    if codes:
        if data['mode'] == '演示活动': raise HTTPException(422, '演示活动不能录入真实兑换码')
        if len(codes) != data['prizeCount'] or len(set(codes)) != len(codes):
            raise HTTPException(422, '兑换码需互不重复，且数量与奖品份数一致')
        data['_codes'] = [encrypt(code) for code in codes]
    if data.get('_codes') and len(data['_codes']) != data['prizeCount']:
        raise HTTPException(422, '请同时更新与奖品份数一致的兑换码')
    if data['mode'] == '演示活动' and data.get('_codes'):
        raise HTTPException(422, '已有真实奖品兑换码的轮次不能切换成演示活动')
    if not data.get('_seed'):
        seed = secrets.token_hex(32)
        data['_seed'], data['seedCommitment'] = encrypt(seed), hashlib.sha256(seed.encode()).hexdigest()
    return data


def public_round(row):
    d = row.data
    result = {'id': row.id, 'name': row.name, 'phase': phase(row), **{k: d.get(k) for k in ['description', 'mode', 'prizeName', 'prizeValue', 'prizeCount', 'cost', 'perUserLimit', *TIMES, 'seedCommitment', 'participantCount', 'totalTickets']}}
    result['participantCount'] = int(d.get('participantCount') or 0)
    result['totalTickets'] = int(d.get('totalTickets') or 0)
    if result['phase'] == '已开奖':
        result.update(winners=d.get('winners', []), drawnAt=d.get('drawnAt', '')+'Z', seed=d.get('seed'), entryDigest=d.get('entryDigest'), algorithm='sha256-ticket-ranking-v1')
    return result


def admin_round(row):
    return {**{k: v for k, v in row.data.items() if not k.startswith('_') and k != 'prizeCodes'}, 'id': row.id, 'name': row.name, 'status': row.status, 'version': row.version, 'phase': phase(row), 'configuredCodes': len(row.data.get('_codes', []))}


def locked_round(db, identity):
    if db.bind.dialect.name == 'sqlite':
        db.execute(text('BEGIN IMMEDIATE'))
    row = db.scalar(select(Record).where(Record.id == identity, Record.module == 'lottery-rounds').with_for_update())
    if not row: raise HTTPException(404, '抽奖轮次不存在')
    return row


class EntryBody(BaseModel):
    quantity: int = Field(default=1, ge=1, le=100)
    requestId: str = Field(pattern=r'^[a-zA-Z0-9-]{8,80}$')


@router.post('/member/lottery/{identity}/enter/')
def enter(identity: str, body: EntryBody, user: User = Depends(require_user), db: Session = Depends(get_db)):
    row = locked_round(db, identity)
    slug = hashlib.sha256((identity + ':' + user.id + ':' + body.requestId).encode()).hexdigest()
    previous = db.scalar(select(Record).where(Record.module == 'lottery-entries', Record.slug == slug))
    if previous:
        if previous.data['quantity'] != body.quantity: raise HTTPException(409, '重复请求的参与数量不一致')
        return {'ok': True, 'tickets': previous.data['tickets'], 'duplicate': True}
    if row.status != '已发布' or phase(row) != '报名进行中': raise HTTPException(409, '本轮当前不能报名')
    existing = entries(db, row.id)
    owned = [r for r in existing if r.owner_id == user.id]
    if sum(r.data['quantity'] for r in owned) + body.quantity > row.data['perUserLimit']:
        raise HTTPException(409, '已达到本轮每人参与上限')
    total = row.data.get('totalTickets', 0)
    if total + body.quantity > 100000: raise HTTPException(409, '本轮参与份额已满')
    tickets = list(range(total + 1, total + body.quantity + 1))
    cost = 0 if row.data['mode'] == '演示活动' else row.data['cost'] * body.quantity
    entry = Record(module='lottery-entries', name=row.name, slug=slug, owner_id=user.id, status='已参与', data={'roundId': row.id, 'quantity': body.quantity, 'tickets': tickets, 'cost': cost, 'participant': '用户 ' + hashlib.sha256((row.id + ':' + user.id).encode()).hexdigest()[:8]})
    db.add(entry); db.flush()
    if cost: award(db, user.id, 'lottery:' + entry.id, '参与抽奖：' + row.name, -cost)
    row.data = {**row.data, 'totalTickets': total + body.quantity, 'participantCount': row.data.get('participantCount', 0) + int(not owned)}
    row.version += 1
    enqueue_invalidation(db, 'free-resources')
    db.commit()
    return {'ok': True, 'tickets': tickets, 'cost': cost}


def settle(db, row, cancel=False):
    if row.status != '已发布': raise HTTPException(409, '只有已发布且未结算的轮次可操作')
    d, all_entries = dict(row.data), entries(db, row.id)
    if cancel:
        for entry in all_entries:
            if entry.data['cost']: award(db, entry.owner_id, 'lottery-refund:' + entry.id, '抽奖取消退还：' + row.name, entry.data['cost'])
            entry.status = '已取消'
        row.status = '已取消'
    else:
        if d['mode'] != '演示活动' and now() < moment(d['drawAt']): raise HTTPException(409, '尚未到开奖时间')
        seed = decrypt(d['_seed'])
        if hashlib.sha256(seed.encode()).hexdigest() != d['seedCommitment']: raise HTTPException(409, '随机种子承诺校验失败')
        pool = [(ticket, entry) for entry in all_entries for ticket in entry.data['tickets']]
        pool.sort(key=lambda item: item[0])
        digest = hashlib.sha256('\n'.join(f'{ticket}:{entry.data["participant"]}' for ticket, entry in pool).encode()).hexdigest()
        selected = sorted(pool, key=lambda item: hashlib.sha256(f'{seed}:{digest}:{item[0]}'.encode()).digest())[:d['prizeCount']]
        winners = []
        for index, (ticket, entry) in enumerate(selected):
            winner = {'ticket': ticket, 'participant': entry.data['participant'], 'prizeName': d['prizeName']}
            winners.append(winner)
            prize = {'ticket': ticket, 'prizeName': d['prizeName'], 'delivery': '演示奖品' if d['mode'] == '演示活动' else '已发放' if d.get('_codes') else '待管理员发放'}
            if d.get('_codes'): prize['_code'] = d['_codes'][index]
            entry.data = {**entry.data, 'prizes': [*entry.data.get('prizes', []), prize]}
        for entry in all_entries: entry.status = '已中奖' if entry.data.get('prizes') else '未中奖'
        d.update(winners=winners, seed=seed, entryDigest=digest, drawnAt=now().isoformat())
        if d['mode'] == '演示活动': d['publishAt'] = now().replace(tzinfo=UTC).isoformat()
        row.status = '已开奖'
    row.data = {**d, 'status': row.status}
    row.version += 1
    enqueue_invalidation(db, 'free-resources')


@router.get('/public/lottery/')
def public_lottery(round_id: str = Query('', max_length=64), db: Session = Depends(get_db)):
    rows = list(db.scalars(select(Record).where(Record.module == 'lottery-rounds', Record.status != '草稿').order_by(Record.created_at.desc())))
    active = next((r for r in rows if r.id == round_id), None) if round_id else next((r for r in rows if r.status == '已发布' and r.data.get('mode') == '正式活动'), next((r for r in rows if r.status == '已发布'), rows[0] if rows else None))
    return {'current': public_round(active) if active else None, 'history': [public_round(r) for r in rows if r.status in ['已开奖', '已取消']], 'serverTime': now().replace(tzinfo=UTC).isoformat()}


@router.get('/public/lottery/{identity}/proof/')
def proof(identity: str, db: Session = Depends(get_db)):
    row = db.get(Record, identity)
    if not row or row.module != 'lottery-rounds' or phase(row) != '已开奖': raise HTTPException(404, '开奖数据尚未公开')
    return {**public_round(row), 'entries': [{'ticket': ticket, 'participant': entry.data['participant']} for entry in entries(db, identity) for ticket in entry.data['tickets']]}


@router.get('/member/lottery/')
def my_lottery(user: User = Depends(require_user), db: Session = Depends(get_db)):
    result = []
    for entry in db.scalars(select(Record).where(Record.module == 'lottery-entries', Record.owner_id == user.id).order_by(Record.created_at.desc()).limit(200)):
        row = db.get(Record, entry.data['roundId'])
        visible = row and phase(row) == '已开奖'
        prizes = [{**{k: v for k, v in prize.items() if not k.startswith('_')}, 'code': decrypt(prize['_code']) if prize.get('_code') else ''} for prize in entry.data.get('prizes', [])] if visible else []
        result.append({'id': entry.id, 'roundId': entry.data['roundId'], 'name': entry.name, 'tickets': entry.data['tickets'], 'cost': entry.data['cost'], 'createdAt': entry.created_at.isoformat()+'Z', 'status': entry.status if visible or entry.status == '已取消' else '已参与', 'prizes': prizes})
    wallet = db.get(Wallet, user.id)
    return {'balance': wallet.balance if wallet else 0, 'entries': result}


def lottery_tick():
    with SessionLocal() as db:
        identities = [r.id for r in db.scalars(select(Record).where(Record.module == 'lottery-rounds', Record.status == '已发布')) if now() >= moment(r.data['drawAt'])]
    for identity in identities:
        with SessionLocal() as db:
            row = locked_round(db, identity)
            if row.status == '已发布': settle(db, row); db.commit()
    return bool(identities)


def run_loop():
    import logging
    import time
    while True:
        try:
            lottery_tick()
        except Exception:
            logging.getLogger(__name__).exception('Scheduled lottery draw failed; retained for retry')
        time.sleep(2)
