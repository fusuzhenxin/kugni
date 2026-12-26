"""Password-confirmed, user/purpose/address-bound email replacement."""
import hmac
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .db import get_db
from .email_verification import code_digest
from .mailer import send_mail
from .models import LoginSession, Record, User, now
from .notifications import queue_email
from .security import hash_token, rate_limit, require_user, verify_password

router = APIRouter(prefix='/auth/email-change', tags=['更换邮箱'])


class ChangeBody(BaseModel):
    email: EmailStr
    current: str = Field(min_length=1, max_length=128)


class ConfirmBody(ChangeBody):
    code: str = Field(pattern=r'^\d{6}$')


def target(db, user, body):
    if not verify_password(body.current, user.password_hash): raise HTTPException(400, '当前密码不正确')
    email = body.email.lower()
    if email == user.email: raise HTTPException(422, '请填写与当前邮箱不同的新邮箱')
    if db.scalar(select(User.id).where(User.email == email)): raise HTTPException(409, '该邮箱已被其他账户使用')
    return email


def digest(user, email, code):
    return code_digest('email-change:' + user.id + ':' + email + ':' + user.password_hash, code)


@router.post('/code/')
def code(body: ChangeBody, user: User = Depends(require_user), db: Session = Depends(get_db)):
    rate_limit(db, 'change-email-check:' + user.id, 20, 3600)
    email = target(db, user, body)
    rate_limit(db, 'change-email-user:' + user.id, 1, 60)
    rate_limit(db, 'change-email-target:' + hash_token(email), 6, 3600)
    value = f'{secrets.randbelow(1000000):06d}'
    send_mail(email, 'KUGNI 更换邮箱验证码', f'你正在将 KUGNI 账户的登录邮箱更换为此地址。\n验证码：{value}\n10 分钟内有效。若非本人操作，请忽略。')
    row = db.scalar(select(Record).where(Record.module == 'email-changes', Record.slug == user.id).with_for_update())
    if not row:
        row = Record(module='email-changes', slug=user.id, owner_id=user.id, name='更换邮箱')
        db.add(row)
    row.status, row.data = 'pending', {'email': email, 'oldEmail': user.email, 'digest': digest(user, email, value),
        'expires': (now() + timedelta(minutes=10)).isoformat(), 'attempts': 0}
    db.commit()
    return {'ok': True, 'retryAfter': 60, 'message': '验证码已发送至新邮箱，请检查收件箱及垃圾邮件'}


@router.post('/confirm/')
def confirm(body: ConfirmBody, request: Request, user: User = Depends(require_user), db: Session = Depends(get_db)):
    rate_limit(db, 'change-email-confirm:' + user.id, 20, 3600)
    email = target(db, user, body)
    row = db.scalar(select(Record).where(Record.module == 'email-changes', Record.slug == user.id).with_for_update())
    if not row or row.status != 'pending' or row.data.get('email') != email or row.data.get('oldEmail') != user.email or row.data.get('expires', '') < now().isoformat() or row.data.get('attempts', 0) >= 5:
        raise HTTPException(400, '验证码无效或已过期，请重新获取')
    if not hmac.compare_digest(row.data['digest'], digest(user, email, body.code)):
        row.data = {**row.data, 'attempts': row.data.get('attempts', 0) + 1}; db.commit()
        raise HTTPException(400, '验证码不正确')
    old = user.email
    user.email = email
    user.profile = {**user.profile, 'emailVerified': True, 'emailVerifiedAt': now().isoformat()}
    row.status = 'used'
    db.execute(delete(LoginSession).where(LoginSession.user_id == user.id, LoginSession.id != request.state.session.id))
    for token in db.scalars(select(Record).where(Record.module == 'password-reset', Record.owner_id == user.id, Record.status == 'pending')): token.status = 'used'
    queue_email(db, 'email-changed:' + row.id + ':' + row.data['expires'], old, 'KUGNI 登录邮箱已更换',
                '你的 KUGNI 登录邮箱已更换。其他设备已退出登录。若非本人操作，请及时联系平台。', user.id)
    db.commit()
    return {'ok': True, 'message': '邮箱已更换，请使用新邮箱登录；其他设备已退出登录'}
