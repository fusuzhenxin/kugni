"""Encrypted code inventory, claimed inside the points transaction."""
import json
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select, update

from .models import Credential, Record, RewardCodeDigest
from .security import decrypt, encrypt, hash_token


def available_code_count(db, reward_id, exclude_id=None):
    today = datetime.now(ZoneInfo('Asia/Shanghai')).date().isoformat()
    rows = db.scalars(select(Record).where(Record.module == 'reward-codes', Record.data['rewardId'].as_string() == reward_id))
    return sum(int(r.data.get('available') or 0) for r in rows if r.id != exclude_id and r.status == '可发放' and (not r.data.get('expires') or r.data['expires'] >= today))


def available_stock(db, reward):
    return available_code_count(db, reward.id) // max(1, int(reward.data.get('codesPerRedemption') or 1))


def import_codes(db, reward_id, text, row, expires=''):
    reward = db.scalar(select(Record).where(Record.id == reward_id, Record.module == 'rewards').with_for_update())
    if not reward:
        raise HTTPException(422, '请选择有效权益')
    values = [s.strip() for s in text.splitlines() if s.strip()]
    if not values or len(values) > 100 or any(len(v) > 1000 for v in values):
        raise HTTPException(422, '每批需要 1–100 行，每行最多 1000 字符')
    digests = [hash_token(v) for v in values]
    if len(set(digests)) != len(values):
        raise HTTPException(409, '批次内存在重复兑换码')
    if db.scalar(select(RewardCodeDigest.digest).where(RewardCodeDigest.digest.in_(digests))):
        raise HTTPException(409, '兑换码已存在于其他批次')
    for digest in digests:
        db.add(RewardCodeDigest(digest=digest, batch_id=row.id))
    if expires and expires < datetime.now(ZoneInfo('Asia/Shanghai')).date().isoformat():
        raise HTTPException(422, '不能导入已过期的兑换码')
    db.add(Credential(id=row.id, encrypted_secret=encrypt(json.dumps(values, ensure_ascii=False)), fingerprint=f'{len(values)} 份'))
    if reward.data.get('deliveryMode') == '自动发码':
        reward.data = {**reward.data, 'stock': (available_code_count(db, reward.id, row.id) + len(values)) // max(1, int(reward.data.get('codesPerRedemption') or 1))}
    reward.version += 1
    return {'rewardId': reward_id, 'available': len(values), 'delivered': 0, 'expires': expires, '_digests': digests}


def claim_code(db, reward, redemption):
    today = datetime.now(ZoneInfo('Asia/Shanghai')).date().isoformat()
    needed = max(1, int(reward.data.get('codesPerRedemption') or 1))
    batches = list(db.scalars(select(Record).where(Record.module == 'reward-codes', Record.status == '可发放', Record.data['rewardId'].as_string() == reward.id).order_by(Record.created_at, Record.id).with_for_update()))
    selected, changes = [], []
    for batch in batches:
        data = batch.data
        if data.get('rewardId') != reward.id or not data.get('available') or (data.get('expires') and data['expires'] < today):
            continue
        index = int(data.get('delivered') or 0)
        credential = db.get(Credential, batch.id)
        if not credential: raise HTTPException(409, '库存凭证暂不可读取，本次不会扣除积分')
        codes = json.loads(decrypt(credential.encrypted_secret))
        count = min(int(data['available']), needed - len(selected))
        if len(codes) < index + count: raise HTTPException(409, '兑换码库存不一致，请联系管理员')
        selected.extend({'value': code, 'expires': data.get('expires', '')} for code in codes[index:index + count])
        changes.append((batch, count))
        if len(selected) == needed: break
    if len(selected) < needed:
        raise HTTPException(409, f'可用兑换码不足，每次需要 {needed} 枚，本次不会扣除积分')
    for batch, count in changes:
        data = batch.data
        updated = db.execute(update(Record).where(Record.id == batch.id, Record.version == batch.version).values(data={**data, 'available': data['available'] - count, 'delivered': int(data.get('delivered') or 0) + count}, version=batch.version + 1))
        if updated.rowcount != 1:
            raise HTTPException(409, '库存正在更新，请重试')
    db.add(Credential(id=redemption.id, encrypted_secret=encrypt(json.dumps(selected, ensure_ascii=False)), fingerprint='已加密发放'))
    redemption.status = '已发放'
    expiry = [item['expires'] for item in selected if item['expires']]
    redemption.data = {**redemption.data, 'deliveryMode': '自动发码', 'credentialFormat': 'codes-v1', 'codeCount': len(selected), 'batchIds': [b.id for b, _ in changes], 'expires': min(expiry) if expiry else ''}


def member_redemption(db, row):
    from .serialization import record_json
    result = record_json(row)
    if row.data.get('deliveryMode') == '自动发码':
        credential = db.get(Credential, row.id)
        if credential:
            text = decrypt(credential.encrypted_secret)
            items = json.loads(text) if row.data.get('credentialFormat') == 'codes-v1' else [{'value': text, 'expires': row.data.get('expires', '')}]
            result['codes'] = items
            result['fulfillment'] = '\n'.join(item['value'] for item in items)
        else:
            result['fulfillment'] = '权益凭证暂不可读取，请联系平台'
    result = {k: v for k, v in result.items() if not k.startswith('_') and k not in ['credentialFormat', 'batchIds', 'batchId']}
    return result


def delete_batch(db, row):
    if row.data.get('delivered'):
        raise HTTPException(409, '批次已有发放记录，不可删除')
    reward = db.scalar(select(Record).where(Record.id == row.data.get('rewardId')).with_for_update())
    if reward:
        if reward.data.get('deliveryMode') == '自动发码':
            reward.data = {**reward.data, 'stock': available_code_count(db, reward.id, row.id) // max(1, int(reward.data.get('codesPerRedemption') or 1))}
        reward.version += 1
