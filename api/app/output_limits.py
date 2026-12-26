"""No application output cap; honor limits required by the upstream protocol."""
import hashlib
from threading import Lock
import time
from urllib.parse import quote

import httpx
from fastapi import HTTPException

_cache, _lock = {}, Lock()


class OutputLimitUnavailable(ValueError):
    public_message = '此 Messages 接口要求输出 token 参数，但未公布模型最大输出量。请使用该服务商支持的 OpenAI 兼容接口，或联系服务商补充模型输出上限信息。'

    def __init__(self): super().__init__(self.public_message)


def advertised_limit(value):
    if not isinstance(value, dict): return None
    for key in ['max_output_tokens', 'maxOutputTokens', 'max_tokens', 'output_token_limit', 'maxOutputTokenCount']:
        limit = value.get(key)
        if type(limit) is int and limit > 0: return limit
    for key in ['data', 'limits']:
        limit = advertised_limit(value.get(key))
        if limit: return limit
    return None


def catalog_limit(model):
    from sqlalchemy import select
    from .db import SessionLocal
    from .models import Record
    with SessionLocal() as db:
        row = db.scalar(select(Record).where(Record.module == 'model-directory', Record.status == '已发布',
                                             Record.data['modelId'].as_string() == model).limit(1))
        return advertised_limit(row.data.get('model')) if row else None


def resolve_budget(base, secret, protocol, model, budget):
    if budget not in [None, 0]: return budget, 'configured'
    if protocol != 'Anthropic Messages': return None, 'provider-default'
    # Messages requires max_tokens. Never invent a huge number, reuse an
    # unrelated context-window size, or silently fall back to 8192/10000.
    key = (base.rstrip('/'), hashlib.sha256(secret.encode()).hexdigest(), model)
    with _lock:
        cached = _cache.get(key)
        if cached and cached[0] > time.monotonic():
            return cached[1], cached[2]
    from .testing import endpoint, request_target
    headers = {'x-api-key': secret, 'anthropic-version': '2023-06-01'}
    limit, source = None, 'provider-model-metadata'
    for suffix in ['/models/' + quote(model, safe=''), '/models']:
        try:
            data = request_target('GET', endpoint(base, suffix), headers, timeout=10)
            if suffix == '/models':
                rows = data.get('data', []) if isinstance(data, dict) else []
                data = next((row for row in rows if isinstance(row, dict) and row.get('id') == model), {})
            limit = advertised_limit(data)
        except (httpx.HTTPError, HTTPException, ValueError, TypeError):
            pass
        if limit: break
    if not limit:
        limit, source = catalog_limit(model), 'published-model-catalog'
    if not limit: source = 'provider-default-unreported'
    with _lock:
        if len(_cache) >= 256: _cache.pop(next(iter(_cache)))
        _cache[key] = (time.monotonic() + (300 if limit else 60), limit, source)
    # Some compatible gateways allow omission and choose their own default.
    # Only report a mandatory-field error if the actual upstream requires one.
    return limit, source
