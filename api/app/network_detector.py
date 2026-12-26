"""On-demand public-IP evidence. No account/model credentials or arbitrary URLs.

The reverse proxy must overwrite X-Forwarded-For; only Uvicorn's trusted client
address is used here. Client reachability is measured separately in the browser.
"""
import asyncio
import hashlib
import hmac
import ipaddress
import time
from collections import OrderedDict
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db
from .security import rate_limit

router = APIRouter(prefix='/network', tags=['network'])
POLICY_URL = 'https://www.anthropic.com/supported-countries'
POLICY_CHECKED = '2026-12-03'
# Official Supported Regions Policy, effective 2026-11-12. Ukraine has subregion
# exclusions: country-level IP evidence alone cannot establish support there.
SUPPORTED = set('AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CO KM CG CD CR CI HR CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ NA NR NP NL NZ NI NE NG MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SO SB ZA KR SS ES LK SD SR SE CH TW TJ TZ TH TL TG TO TT TN TR TM TV UG AE GB US UY UZ VU VA VN ZM ZW'.split())
TERRITORIES = dict.fromkeys('PR GU VI AS MP UM'.split(), 'US') | dict.fromkeys('GF GP MQ RE YT BL MF PM PF NC WF TF'.split(), 'FR') | dict.fromkeys('AI BM IO VG KY FK GI MS PN SH TC GG JE IM'.split(), 'GB') | dict.fromkeys('AW CW SX BQ'.split(), 'NL') | {'AX': 'FI', 'FO': 'DK', 'GL': 'DK', 'CK': 'NZ', 'NU': 'NZ', 'TK': 'NZ', 'NF': 'AU', 'CC': 'AU', 'CX': 'AU', 'SJ': 'NO'}
_cache: OrderedDict[str, tuple[float, dict]] = OrderedDict()
_locks: dict[str, asyncio.Lock] = {}


def public_ip(value: str) -> str:
    try:
        address = ipaddress.ip_address(value.strip())
    except ValueError:
        raise HTTPException(422, 'A valid public IPv4 or IPv6 address is required')
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
        address = address.ipv4_mapped
    if not address.is_global or address.is_multicast:
        raise HTTPException(422, 'Only public unicast addresses can be inspected')
    return str(address)


def mask_ip(value: str) -> str:
    address = ipaddress.ip_address(value)
    return '.'.join(value.split('.')[:2]) + '.*.*' if address.version == 4 else ':'.join(address.exploded.split(':')[:3]) + ':…'


def supported_region(code: str) -> bool | None:
    if not code or code == 'UA':
        return None
    return TERRITORIES.get(code, code) in SUPPORTED


def normalize(ip: str, data: dict, source: str) -> dict:
    # Missing classification stays null. An absent VPN field is NOT "not a VPN".
    if source == 'ipquery.io':
        geo, isp, risk = data.get('location') or {}, data.get('isp') or {}, data.get('risk') or {}
        flags = {name: risk.get(key) if type(risk.get(key)) is bool else None for name, key in {
            'datacenter': 'is_datacenter', 'proxy': 'is_proxy', 'vpn': 'is_vpn', 'tor': 'is_tor', 'abuser': 'is_abuser'}.items()}
        return dict(ip=ip, country=geo.get('country'), countryCode=geo.get('country_code'), region=geo.get('state'), city=geo.get('city'),
                    timezone=geo.get('timezone'), asn=str(isp.get('asn') or '').removeprefix('AS') or None,
                    organization=isp.get('isp') or isp.get('org'), networkType='datacenter' if flags['datacenter'] is True else None, flags=flags)
    if source == 'ipapi.is':
        geo = data.get('location') or {}
        asn = data.get('asn') if isinstance(data.get('asn'), dict) else {}
        company = data.get('company') if isinstance(data.get('company'), dict) else {'name': data.get('company')}
        country, code = geo.get('country'), geo.get('country_code')
        flags = {name: data.get(key) if type(data.get(key)) is bool else None for name, key in {
            'datacenter': 'is_datacenter', 'proxy': 'is_proxy', 'vpn': 'is_vpn', 'tor': 'is_tor', 'abuser': 'is_abuser'}.items()}
        return dict(ip=ip, country=country or data.get('country'), countryCode=code or data.get('country_code'), region=geo.get('state') or data.get('region'), city=geo.get('city') or data.get('city'), timezone=geo.get('timezone') or data.get('timezone'),
                    asn=asn.get('asn'), organization=asn.get('org') or company.get('name'), networkType=company.get('type') or asn.get('type'), flags=flags)
    geo = data.get('connection') or {}
    return dict(ip=ip, country=data.get('country'), countryCode=data.get('country_code'), region=data.get('region'), city=data.get('city'),
                timezone=(data.get('timezone') or {}).get('id'), asn=geo.get('asn'), organization=geo.get('isp') or geo.get('org'), networkType=None,
                flags=dict.fromkeys(['datacenter', 'proxy', 'vpn', 'tor', 'abuser']))


async def lookup_evidence(ip: str) -> dict:
    cached = _cache.get(ip)
    if cached and time.monotonic() - cached[0] < 900:
        return {**cached[1], 'cached': True}
    if ip not in _locks and len(_locks) >= 32:
        raise HTTPException(503, 'Network evidence is busy; retry shortly')
    lock = _locks.setdefault(ip, asyncio.Lock())
    try:
        async with lock:
            cached = _cache.get(ip)
            if cached and time.monotonic() - cached[0] < 900:
                return {**cached[1], 'cached': True}
            result = dict(ip=ip, country=None, countryCode=None, region=None, city=None, timezone=None, asn=None, organization=None, networkType=None,
                          flags=dict.fromkeys(['datacenter', 'proxy', 'vpn', 'tor', 'abuser']))
            sources = []
            async with httpx.AsyncClient(timeout=4, trust_env=False, follow_redirects=False, headers={'User-Agent': 'KUGNI-Network-Check/1.0'}) as client:
                for source, url in [('ipquery.io', 'https://api.ipquery.io/' + ip), ('ipapi.is', 'https://api.ipapi.is/'), ('ipwho.is', 'https://ipwho.is/' + ip)]:
                    try:
                        response = await client.get(url, params={'q': ip} if source == 'ipapi.is' else None)
                        response.raise_for_status()
                        if len(response.content) > 100_000:
                            raise ValueError('Oversized provider response')
                        data = response.json()
                        # Providers must actually return evidence for the requested address.
                        if data.get('success') is False or data.get('error') or public_ip(str(data.get('ip', ''))) != ip:
                            raise ValueError('Invalid provider evidence')
                        normalized = normalize(ip, data, source)
                        for key, value in normalized.items():
                            if value is not None:
                                if key == 'flags':
                                    result[key] = {name: value.get(name) if value.get(name) is not None else result[key].get(name) for name in result[key]}
                                else:
                                    result[key] = value
                        sources.append({'name': source, 'status': 'ok'})
                        if result['countryCode']:
                            break
                    except (httpx.HTTPError, ValueError, TypeError, AttributeError, HTTPException):
                        sources.append({'name': source, 'status': 'unavailable'})
            result.update(status='ok' if result['countryCode'] else 'unknown', sources=sources, observedAt=datetime.now(timezone.utc).isoformat(),
                          supportedRegion=supported_region(str(result['countryCode'] or '')), policyUrl=POLICY_URL, policyChecked=POLICY_CHECKED, cached=False)
            _cache[ip] = (time.monotonic(), result)
            _cache.move_to_end(ip)
            while len(_cache) > 512:
                _cache.popitem(last=False)
            return result
    finally:
        if not lock.locked():
            _locks.pop(ip, None)


def throttle(request: Request, db: Session) -> None:
    key = hmac.new(settings().secret_key.encode(), (request.client.host if request.client else 'unknown').encode(), hashlib.sha256).hexdigest()
    rate_limit(db, 'network:' + key, 90, 600)


@router.get('/ping/')
def ping():
    return {'status': 'ok'}


@router.get('/lookup/')
async def lookup(request: Request, ip: str = Query(max_length=64), db: Session = Depends(get_db)):
    address = public_ip(ip)
    throttle(request, db)
    return await lookup_evidence(address)


@router.get('/inspect/')
async def inspect(request: Request, format: str = 'json', mask: bool = True, db: Session = Depends(get_db)):
    throttle(request, db)
    raw = request.client.host if request.client else ''
    try:
        address = public_ip(raw)
    except HTTPException:
        result = {'ip': None, 'status': 'unknown', 'reason': 'No public client address was provided by the trusted reverse proxy'}
    else:
        result = await lookup_evidence(address)
    if format == 'text':
        value = mask_ip(result['ip']) if result.get('ip') and mask else result.get('ip') or 'unknown'
        return PlainTextResponse(f"KUGNI Claude environment — server-observed exit only\nIP: {value}\nCountry: {result.get('country') or 'unknown'}\nOrganization: {result.get('organization') or 'unknown'}\nEvidence: {result['status']}\nThis does not test Claude API authentication, DNS, WebRTC or terminal proxy settings.\n")
    return result
