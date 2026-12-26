"""AIGoCode's public group catalogue: final CNY charges, not official USD rates."""
import json
import re
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup

from .station_catalog_adapters import Catalog, array, number

ADAPTER = 'AIGoCode 公开模型广场'
STATUS_ADAPTER = 'AIGoCode 分组开放状态'
PATH = '/api/public/groups'
PRICE_KEYS = {'input': 'inputQuotaPer1M', 'output': 'outputQuotaPer1M',
              'cache': 'cacheReadQuotaPer1M', 'cacheWrite': 'cacheWriteQuotaPer1M',
              'cacheWrite1h': 'cacheWrite1hQuotaPer1M'}


def groups(raw):
    from .station_sources import plain
    if not isinstance(raw, dict) or raw.get('success') is False or raw.get('error'):
        raise ValueError('AIGoCode 分组接口未确认成功，保留上次资料')
    rows, ids, identities = [], set(), set()
    for group in array(raw.get('groups'), 300):
        identity = group.get('id')
        if not isinstance(identity, str) or not identity or identity in ids:
            raise ValueError('AIGoCode 分组标识缺失或重复')
        ids.add(identity)
        name = plain(group.get('name', ''), 180)
        if not name:
            raise ValueError('AIGoCode 分组名称缺失')
        try:
            meta = json.loads(group.get('description', ''))
        except (ValueError, TypeError):
            raise ValueError('AIGoCode 分组配置格式变化，保留上次资料')
        if not isinstance(meta, dict) or type(meta.get('available')) is not bool:
            raise ValueError('AIGoCode 分组未明确公开开放状态')
        models = array(group.get('models'), 3000)
        for model in models:
            model_id = model.get('modelId')
            if not isinstance(model_id, str) or not model_id.strip() or (identity, model_id.strip()) in identities:
                raise ValueError('AIGoCode API 型号缺失或分组内重复')
            identities.add((identity, model_id.strip()))
        rows.append((group, meta, name, models))
    if not rows:
        raise ValueError('AIGoCode 分组目录为空，保留上次资料')
    names = [name for _, _, name, _ in rows]
    return [(g, m, name + (' [' + g['id'] + ']' if names.count(name) > 1 else ''), models)
            for g, m, name, models in rows]


def prices(row):
    values = {key: number(row.get(field)) for key, field in PRICE_KEYS.items()}
    if values['input'] is None or values['output'] is None or any(
            field in row and row[field] is not None and values[key] is None for key, field in PRICE_KEYS.items()):
        raise ValueError('AIGoCode Token 单价无效，保留上次资料')
    return values


def context_tiers(values):
    from .station_sources import plain
    result = [{'label': plain(row.get('label', ''), 120), **prices(row)} for row in array(values, 30)]
    if len(result) != 2:
        return result, False
    low = re.fullmatch(r'([≤<])\s*(\d+(?:\.\d+)?)\s*([KM]?)\s*tokens', result[0]['label'], re.I)
    high = re.fullmatch(r'([≥>])\s*(\d+(?:\.\d+)?)\s*([KM]?)\s*tokens', result[1]['label'], re.I)
    if not low or not high:
        return result, False
    def tokens(match):
        value = float(match[2]) * {'': 1, 'K': 1000, 'M': 1000000}[match[3].upper()]
        if not value.is_integer() or not 1 <= value <= 1e9:
            raise ValueError('AIGoCode 上下文边界无效')
        return int(value)
    maximum = tokens(low) - (1 if low[1] == '<' else 0)
    minimum = tokens(high) + (1 if high[1] == '>' else 0)
    if maximum + 1 != minimum:
        raise ValueError('AIGoCode 上下文档位不连续，未用于价格估算')
    result[0].update(minInputTokens=0, maxInputTokens=maximum)
    result[1].update(minInputTokens=minimum, maxInputTokens=None)
    return result, True


def time_tiers(values):
    result, seen = [], set()
    for row in array(values, 30):
        identity, schedule = row.get('id'), row.get('schedule')
        if not isinstance(identity, str) or not identity or len(identity) > 80 or identity in seen or not isinstance(schedule, dict):
            raise ValueError('AIGoCode 分时计费结构无效')
        seen.add(identity)
        zone = schedule.get('timezone')
        if not isinstance(zone, str):
            raise ValueError('AIGoCode 分时计费缺少时区')
        try:
            ZoneInfo(zone)
        except (ValueError, KeyError):
            raise ValueError('AIGoCode 分时计费时区无效')
        days = schedule.get('daysOfWeek', [])
        if not isinstance(days, list) or any(type(d) is not int or not 1 <= d <= 7 for d in days):
            raise ValueError('AIGoCode 分时计费星期无效')
        windows = []
        for window in array(schedule.get('windows', []), 30):
            if any(not isinstance(window.get(k), str) or not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', window[k]) for k in ['start', 'end']):
                raise ValueError('AIGoCode 分时计费时段无效')
            windows.append({key: window[key] for key in ['start', 'end']})
        result.append({'id': identity, 'schedule': {'timezone': zone, 'daysOfWeek': days, 'windows': windows}, **prices(row)})
    if not result:
        raise ValueError('AIGoCode 分时计费缺少价格')
    return result


def parse_catalog(raw, html, cfg):
    from .station_sources import plain
    from .station_pricing import fmt
    text = BeautifulSoup(html, 'html.parser').get_text(' ', strip=True)
    if not re.search(r'充值\s*[¥￥]\s*1\s*=\s*1\s*额度[，,]?\s*分组价格以人民币展示', text):
        raise ValueError('AIGoCode 充值额度与人民币换算未核实，保留上次资料')
    out = Catalog(cfg, PATH, '/models')
    source = groups(raw)
    unavailable = []
    for group, meta, name, models in source:
        if not meta['available']:
            unavailable.append({'id': group['id'], 'name': name, 'models': len(models)})
            continue
        for model in models:
            identity = model['modelId'].strip()
            note = '官网最终人民币分组单价已含倍率，不再重复乘倍率或汇率。'
            if meta.get('summary'):
                note += plain(str(meta['summary']), 300)
            if model.get('category', 'text') == 'text':
                if model.get('code') != 'PLATFORM_CREDITS_PER_MILLION' or model.get('displayKind') != 'platform_credits':
                    raise ValueError('AIGoCode Token 计费单位变化，保留上次资料')
                value, tiers, mode = prices(model), [], 'standard'
                if model.get('contextTiers'):
                    tiers, comparable = context_tiers(model['contextTiers'])
                    mode = 'tiered_expr' if comparable else 'source-context-tiers'
                    value = tiers[0]
                if model.get('timeTiers'):
                    mode = 'source-time-tiers'
                out.add(identity, name, currency='CNY', input=value['input'], output=value['output'],
                        cache=value['cache'], mode=mode, tiers=tiers, note=note)
                row = out.rows[-1]
                row['pricing'].update(cacheWrite=value['cacheWrite'], cacheWrite1h=value['cacheWrite1h'])
                if model.get('timeTiers'):
                    row['pricing'].update(dynamic=True, timeTiers=time_tiers(model['timeTiers']))
                    row['cells'][3] += ' · 分时计费'
                if tiers and mode != 'tiered_expr':
                    row['pricing']['dynamic'] = True
            elif model.get('billingMode') == 'fixed' and model.get('priceUnit') == 'request':
                tiers = []
                for tier in array(model.get('priceTiers'), 100):
                    label, amount = plain(tier.get('label', ''), 100), number(tier.get('quota'))
                    if not label or amount is None or label in [t['label'] for t in tiers]:
                        raise ValueError('AIGoCode 生图规格价格无效')
                    tiers.append({'label': label, 'pricePerCall': amount})
                if not tiers:
                    raise ValueError('AIGoCode 生图规格为空')
                out.add(identity, name, currency='CNY', mode='source-image-tiers', note=note + '按图片规格计次，不作为统一调用单价。')
                row = out.rows[-1]
                row['pricing'].update(unit='次', dynamic=True, imagePriceTiers=tiers)
                row['cells'][3] = ' · '.join(t['label'] + ' ¥' + fmt(t['pricePerCall']) + '/次' for t in tiers)
            else:
                raise ValueError('AIGoCode 新计费类型尚未适配，保留上次资料')
            ratio = number(model.get('rateMultiplier', group.get('rateMultiplier')))
            row['cells'][2] = ('¥' + fmt(ratio) + ' / ' + ('$1' if meta.get('currency') == 'USD' else '¥1')) if ratio is not None else '—'
            row['pricing'].update(sourceGroupId=group['id'], sourceRateMultiplier=ratio,
                                  sourceRateCurrency=meta.get('currency'), category=model.get('category', 'text'))
    result = out.finish()
    result.update(sourceGroupCount=len(source), unavailableGroups=unavailable,
                  sourceRowCount=sum(len(models) for _, _, _, models in source))
    if any(row['pricing'].get('dynamic') for row in out.rows):
        result['warnings'].append('分时或生图规格价格已保留，未作为统一固定单价参与估算')
    return result


def catalog_status(client, cfg):
    from .station_public_adapters import snapshot
    rows = []
    for group, meta, name, models in groups(client.get(cfg['sourceBaseUrl'] + PATH)):
        rows.append({'id': 'aigocode:group:' + group['id'], 'name': name, 'group': name,
                     'modelIds': [model['modelId'].strip() for model in models], 'sourceAvailable': meta['available'],
                     'status': '未知', 'reportedStatus': '已开放' if meta['available'] else '维护中',
                     'heartbeatAt': '', 'history': [],
                     'note': '站方分组开放配置，非实时调用检测；未提供成功率、延迟和历史状态。'})
    return {**snapshot(cfg, rows), 'sourceUrl': cfg['sourceBaseUrl'] + '/models',
            'historyKind': 'configuration', 'supportedRanges': [], 'historyCoverage': 'none'}


def fetch_catalog(client, cfg):
    return parse_catalog(client.get(cfg['sourceBaseUrl'] + PATH), client.text(cfg['sourceBaseUrl'] + '/models'), cfg)
