"""Transactional member notices and durable, preference-aware email delivery."""
import hashlib
import html
import re
import time
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException

from sqlalchemy import select, update

from .config import settings
from .db import SessionLocal
from .mailer import send_mail
from .models import Record, User, now


def event_slug(event, user_id):
    return hashlib.sha256((event + ':' + user_id).encode()).hexdigest()


def email_allowed(user, category):
    prefs = {'review': True, 'benefits': False, **user.profile.get('notifications', {})}
    return bool(user.enabled and user.profile.get('emailVerified') and prefs.get(category, False))


def queue_email(db, event, recipient, title, body, user_id=None, category='security'):
    slug = event_slug(event, user_id or recipient)
    if db.scalar(select(Record.id).where(Record.module == 'mail-outbox', Record.slug == slug)):
        return
    db.add(Record(module='mail-outbox', slug=slug, owner_id=user_id, name=title, status='待发送',
        data={'recipient': recipient, 'body': body, 'category': category, 'attempts': 0, 'nextAttempt': now().isoformat()}))


def notify(db, user_id, event, title, body, path='/account/settings/', category='review'):
    user = db.get(User, user_id)
    if not user or not user.enabled: return
    slug = event_slug(event, user_id)
    if db.scalar(select(Record.id).where(Record.module == 'messages', Record.slug == slug)): return
    if category == 'benefits' and not email_allowed(user, category): return
    db.add(Record(module='messages', slug=slug, name=title, owner_id=user_id, status='未读',
                  data={'body': body, 'path': path, 'category': category}))
    if email_allowed(user, category):
        queue_email(db, event, user.email, title, body + '\n\n查看详情：' + settings().action_origin + path,
                    user_id, category)


def queue_benefits(db, station):
    event = 'station-promo:' + station.id + ':' + str(station.version)
    queue_broadcast(db, event, station.name + ' 福利更新', station.data.get('promo', ''),
                    '/stations/' + station.slug + '/', end=station.data.get('promoExpires'))


def date_boundary(value, extra_days=0):
    if not value: return ''
    try:
        value = datetime.strptime(value, '%Y-%m-%d').replace(tzinfo=ZoneInfo('Asia/Shanghai')) + timedelta(days=extra_days)
        return value.astimezone(UTC).replace(tzinfo=None).isoformat()
    except (ValueError, TypeError): raise HTTPException(422, '活动日期格式无效') from None


def queue_broadcast(db, event, title, body, path, start='', end=''):
    slug = event_slug(event, '')
    if db.scalar(select(Record.id).where(Record.module == 'notification-broadcasts', Record.slug == slug)): return
    db.add(Record(module='notification-broadcasts', slug=slug, name=title, status='待发送',
        data={'event': event, 'body': re.sub('<[^>]+>', '', html.unescape(body))[:1000],
        'path': path, 'cursor': '', 'notBefore': date_boundary(start), 'expiresAt': date_boundary(end, 1)}))


def expand_benefits(db):
    job = db.scalar(select(Record).where(Record.module == 'notification-broadcasts', Record.status == '待发送',
        Record.data['notBefore'].as_string() <= now().isoformat()).order_by(Record.created_at).with_for_update(skip_locked=True).limit(1))
    if not job: return False
    if job.data.get('expiresAt') and job.data['expiresAt'] <= now().isoformat():
        job.status = '已过期'; db.commit(); return True
    users = list(db.scalars(select(User).where(User.enabled.is_(True), User.id > job.data['cursor'],
                 User.created_at <= job.created_at).order_by(User.id).limit(100)))
    for user in users:
        notify(db, user.id, job.data['event'], job.name, job.data['body'], job.data['path'], 'benefits')
    job.data = {**job.data, 'cursor': users[-1].id if users else job.data['cursor']}
    if len(users) < 100: job.status = '已完成'
    db.commit()
    return True


def mail_tick():
    with SessionLocal() as db:
        if expand_benefits(db): return True
        row = db.scalar(select(Record).where(Record.module == 'mail-outbox', Record.status.in_(['待发送', '重试中', '发送中']),
            Record.data['nextAttempt'].as_string() <= now().isoformat()).order_by(Record.created_at).limit(1))
        if not row: return False
        data = dict(row.data)
        user = db.get(User, row.owner_id) if row.owner_id else None
        if data['category'] != 'security' and (not user or not email_allowed(user, data['category'])):
            row.status = '已跳过'; db.commit(); return True
        # Conditional claim also protects SQLite, where FOR UPDATE is ignored.
        claimed = db.execute(update(Record).where(Record.id == row.id, Record.version == row.version).values(
            version=row.version + 1, status='发送中', data={**data, 'nextAttempt': (now() + timedelta(minutes=2)).isoformat()}))
        if claimed.rowcount != 1: db.rollback(); return False
        db.commit()
        try:
            send_mail(data['recipient'], row.name, data['body'])
            row.status = '已发送'
            row.data = {**data, 'attempts': data.get('attempts', 0) + 1, 'sentAt': now().isoformat(), 'error': ''}
        except Exception:
            attempts = data.get('attempts', 0) + 1
            row.status = '发送失败' if attempts >= 5 else '重试中'
            row.data = {**data, 'attempts': attempts, 'error': '邮件发送失败，请检查邮件服务或收件地址',
                        'nextAttempt': (now() + timedelta(minutes=min(60, 2 ** attempts))).isoformat()}
        db.commit()
        return True


def run_loop():
    while True:
        try: worked = mail_tick()
        except Exception: worked = False
        if not worked: time.sleep(2)
