"""Resolve official destinations from collected station records, never query targets."""
import ipaddress
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import Record

router = APIRouter(prefix='/public/stations', tags=['站点访问'])


def destination(data):
    for value in [data.get('registerUrl'), data.get('domain')]:
        if not isinstance(value, str) or any(ord(c) < 32 for c in value):
            continue
        value = value.strip()
        try:
            url = urlsplit(value)
            if url.scheme not in ['http', 'https'] or not url.hostname or url.username or url.password:
                continue
            url.port  # Validate a malformed or out-of-range port before redirecting.
            host = url.hostname.lower()
            if '%' in host or '\\' in value or any(c.isspace() for c in host):
                continue
            if host == 'localhost' or host.endswith(('.localhost', '.local')):
                continue
            try:
                if not ipaddress.ip_address(host).is_global:
                    continue
            except ValueError:
                if '.' not in host:
                    continue
            return value
        except ValueError:
            continue
    raise HTTPException(404, '站点官网地址暂不可用')


@router.get('/{slug}/visit/')
def visit(slug: str, db: Session = Depends(get_db)):
    station = db.scalar(select(Record).where(Record.module == 'stations', Record.slug == slug, Record.status == '已收录'))
    if not station:
        raise HTTPException(404, '站点不存在或已隐藏')
    # Existing click beacons remain the only analytics writer for ordinary links.
    return RedirectResponse(destination(station.data), status_code=302,
                            headers={'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow'})
