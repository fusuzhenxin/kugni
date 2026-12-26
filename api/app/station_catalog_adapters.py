"""Exact catalog adapters for provider-owned public and authorized user pages.

Only normalized model/group/price fields leave this module. Account profiles,
upstream credentials and arbitrary source configuration are never persisted.
"""
import math

from .models import now

ADAPTERS = ['Sub2API 公开模型广场', 'Sub2API 登录模型广场', 'Sidrune 公开模型广场',
            'RightCode 公开报价', 'AuraLink 模型市场', 'OpenOx 公开模型目录',
            'ChatAnywhere 公开模型目录', 'AIHUBMIX 公开模型广场', 'AICodeMirror 公开模型目录', 'AIGoCode 公开模型广场', 'Foxcode 公开模型广场',
            'NFTAI 公开报价', 'BuyToken 公开报价', 'Sub2API 人民币公开报价']


def number(value):
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return None
    try:
        value = float(value)
    except (ValueError, OverflowError):
        return None
    return value if math.isfinite(value) and 0 <= value <= 1e12 else None


def array(value, limit=10000):
    if not isinstance(value, list) or len(value) > limit or any(not isinstance(r, dict) for r in value):
        raise ValueError('模型广场结构无效或超过数量限制，保留上次资料')
    return value


def unpack(raw):
    if not isinstance(raw, dict) or raw.get('success') is False or 'code' in raw and raw['code'] != 0:
        raise ValueError('模型广场接口未确认成功，保留上次资料')
    data = raw.get('data', raw)
    if not isinstance(data, dict):
        raise ValueError('模型广场正文格式无效')
    return data


class Catalog:
    def __init__(self, cfg, path, page):
        self.cfg, self.path, self.page = cfg, path, page
        self.rows, self.seen, self.models, self.warnings = [], set(), [], []

    def add(self, model, group, *, currency='未确认', input=None, output=None, cache=None,
            call=None, ratio=None, mode='catalog', tiers=None, note=''):
        from .station_sources import plain
        from .station_pricing import fmt
        model, group = plain(str(model or ''), 180), plain(str(group or ''), 180)
        if not model or not group:
            raise ValueError('模型广场缺少准确型号或分组')
        key = model, group
        if key in self.seen:
            raise ValueError('模型广场存在重复型号与分组，保留上次资料')
        self.seen.add(key)
        if model not in self.models:
            self.models.append(model)
        if currency not in ['USD', 'CNY']:
            input = output = cache = call = None
        values = [input, output, cache, call]
        if any(v is not None and number(v) is None for v in values):
            raise ValueError('模型报价数值无效')
        verified = input is not None and output is not None or call is not None
        symbol = {'USD': '$', 'CNY': '¥'}.get(currency, '')
        text = (f'{symbol}{fmt(input)} / {symbol}{fmt(output)} · /M' if input is not None and output is not None
                else f'{symbol}{fmt(call)} / 次' if call is not None else '来源报价待核实')
        if tiers and verified:
            text += ' · 按上下文档位'
        self.rows.append({'cells': [model, group, fmt(ratio) + 'x' if ratio is not None else '—', text,
                                    f'{symbol}{fmt(cache)} /M' if cache is not None else '—', '未测', '—'],
            'pricing': {'modelId': model, 'group': group, 'groupRatio': ratio, 'currency': currency,
                        'unit': '次' if call is not None else '百万 Token' if verified else '未确认',
                        'quotaType': 1 if call is not None else 0 if verified else None,
                        'input': input, 'output': output, 'cache': cache, 'pricePerCall': call,
                        'unitVerified': verified, 'billingMode': mode, 'billingScope': plain(note, 500),
                        **({'tiers': tiers} if tiers else {})}})
        if len(self.rows) > 30000:
            raise ValueError('型号与分组报价超过上限')

    def finish(self):
        from .station_pricing import HEADERS
        if not self.rows:
            raise ValueError('模型广场没有已开放的型号与分组，保留上次资料')
        if any(not r['pricing']['unitVerified'] for r in self.rows):
            self.warnings.append('部分型号含订阅、时段、多模态或未核实计费；已同步准确型号，不推测金额')
        return {'headers': HEADERS, 'rows': self.rows, 'modelIds': self.models, 'modelCount': len(self.models),
                'groupCount': len({r['cells'][1] for r in self.rows}),
                'sourceUrl': self.cfg['sourceBaseUrl'] + self.page,
                'sourceApiUrl': self.cfg['sourceBaseUrl'] + self.path,
                'collectedAt': now().isoformat(), 'dataAsOf': now().date().isoformat(),
                'currency': self.rows[0]['pricing']['currency'], 'tokenPriceBase': None,
                'unitVerified': all(r['pricing']['unitVerified'] for r in self.rows),
                'warnings': list(dict.fromkeys(self.warnings)), 'billingRules': {}}


def sub2_catalog(raw, cfg):
    data = unpack(raw)
    out = Catalog(cfg, '/api/v1/model-plaza', '/model-plaza')
    for group in array(data.get('groups'), 300):
        rate = number(group.get('rate_multiplier'))
        for model in array(group.get('models')):
            price = model.get('pricing')
            if not isinstance(price, dict):
                raise ValueError('模型广场缺少定价结构')
            simple = (price.get('billing_mode') == 'token' and rate is not None
                      and not group.get('peak_rate_enabled') and not model.get('time_pricing')
                      and group.get('subscription_type', 'standard') == 'standard')
            def amount(value):
                n = number(value)
                return n * rate * 1000000 if n is not None and simple else None
            tiers = []
            for tier in array(price.get('intervals') or [], 100):
                minimum, maximum = number(tier.get('min_tokens')), number(tier.get('max_tokens'))
                if minimum is None or maximum is not None and maximum < minimum:
                    raise ValueError('上下文价格区间无效')
                # Source UI denotes > lower bound after the initial inclusive tier.
                tiers.append({'minInputTokens': int(minimum) + (1 if tiers else 0),
                              'maxInputTokens': int(maximum) if maximum is not None else None,
                              'input': amount(tier.get('input_price')), 'output': amount(tier.get('output_price')),
                              'cache': amount(tier.get('cache_read_price'))})
            first = tiers[0] if tiers else {}
            out.add(model.get('name'), group.get('name'), currency='USD', ratio=rate,
                    input=first.get('input', amount(price.get('input_price'))),
                    output=first.get('output', amount(price.get('output_price'))),
                    cache=first.get('cache', amount(price.get('cache_read_price'))), mode='sub2api-token' if simple else 'sub2api-variable',
                    tiers=tiers if simple else None,
                    note='站方 USD 账面额度报价，已应用公开分组倍率；不含充值优惠、个人专属倍率及缓存写入费用')
    return out.finish()


def sidrune_catalog(raw, cfg):
    data = unpack(raw)
    out = Catalog(cfg, '/api/v1/model-plaza/public', '/model-plaza')
    groups = array(data.get('groups'), 300)
    lookup = {g.get('id'): g for g in groups}
    for model in array(data.get('pricing')):
        ids = model.get('group_ids')
        if not isinstance(ids, list) or len(ids) > 300:
            raise ValueError('Sidrune 型号与分组关联无效')
        for identity in ids:
            group = lookup.get(identity)
            if not group:
                continue  # Only currently published groups are included.
            allow = group.get('model_allowlist') or {}
            if allow.get('enabled') and model.get('name') not in allow.get('models', []):
                continue
            out.add(model.get('name'), group.get('name'), ratio=number(group.get('effective_rate_multiplier')),
                    note='站方按充值额度和分组汇率计费；未将美元基价直接视为人民币实付价')
    return out.finish()


def rightcode_catalog(raw, cfg):
    data = unpack(raw)
    out = Catalog(cfg, '/models/public', '/console/models')
    for group in array(data.get('upstreams'), 300):
        for model in array(group.get('models')):
            if model.get('is_available') is not True:
                continue
            prices = model.get('effective_price_config')
            if not isinstance(prices, dict):
                prices = {}
            simple = not model.get('time_periods') and not model.get('param_rules')
            currency = group.get('official_currency', '未确认')
            tiers, minimum = [], 0
            for tier in array(prices.get('tiers') or [], 100):
                upper = number(tier.get('max_context_length'))
                tiers.append({'minInputTokens': minimum, 'maxInputTokens': int(upper) if upper is not None else None,
                              'input': number(tier.get('input_price')), 'output': number(tier.get('output_price')),
                              'cache': number(tier.get('cache_read_input_price'))})
                if upper is not None:
                    minimum = int(upper) + 1
                if tier.get('max_output_length') is not None:
                    simple = False  # A two-dimensional rate cannot be flattened.
            first = tiers[0] if tiers else {}
            out.add(model.get('name'), group.get('name'), currency=currency,
                    input=first.get('input', number(prices.get('input_price'))) if simple else None,
                    output=first.get('output', number(prices.get('output_price'))) if simple else None,
                    cache=first.get('cache', number(prices.get('cache_read_input_price'))) if simple else None,
                    call=number(prices.get('request_price')) if simple and model.get('billing_mode') == 'request' else None,
                    ratio=number(model.get('effective_total_multiplier')), mode='rightcode-effective', tiers=tiers if simple else None,
                    note='站方已应用公开倍率的报价；未重复乘倍率，不含个人专属优惠与缓存写入费用')
    return out.finish()


def auralink_catalog(raw, cfg):
    data = unpack(raw)
    out = Catalog(cfg, '/customer-api/catalog', '/models')
    for model in array(data.get('models')):
        if model.get('available') is not True:
            continue
        routes = array(model.get('routes') or [], 300)
        for route in routes:
            simple = not route.get('media')
            group = route.get('group_name')
            if sum(r.get('group_name') == group for r in routes) > 1:
                group = str(group or '') + ' · ' + str(route.get('group_id') or '')
            out.add(model.get('id'), group, currency=data.get('currency', '未确认'),
                    input=number(route.get('input_per_million')) if simple else None,
                    output=number(route.get('output_per_million')) if simple else None,
                    cache=number(route.get('cache_per_million')) if simple else None,
                    mode='auralink-route', note='当前已开放的精确型号与实际路由分组；多模态规格不换算成文字 Token 报价')
    return out.finish()


def openox_catalog(raw, cfg):
    data = unpack(raw)
    out = Catalog(cfg, '/api/pricing', '/models')
    groups = array(data.get('groups'), 300)
    for model in array(data.get('models')):
        rates = model.get('group_rates') or {}
        if model.get('status') != 'enabled' or rates.get('route_disabled') or rates.get('pricing_pending'):
            continue
        for group in groups:
            if group.get('product_line') != model.get('product_line'):
                continue
            out.add(model.get('model_id'), group.get('display_name') or group.get('name'),
                    ratio=number(group.get('rate_multiplier')), note='已开放目录；账面单位、充值汇率、分组和规格定价分开，未推测最终价格')
    return out.finish()


def chatanywhere_catalog(raw, cfg):
    data = unpack(raw)
    out = Catalog(cfg, '/api/public/models/prices', '/pricing')
    groups = {g.get('value'): g.get('label') for g in array(data.get('modelGroups'), 300)}
    for model in array(data.get('records')):
        group = groups.get(model.get('modelGroup'))
        if not group:
            raise ValueError('ChatAnywhere 模型分组缺失，保留上次资料')
        out.add(model.get('model'), group,
                note='官网公开模型目录；来源包含独立结算比例及阶梯价格，未将未核实单位换算为实付价格')
    return out.finish()


def aihubmix_catalog(client, cfg):
    """Read every actual UI page; reject changed totals or duplicate models."""
    out = Catalog(cfg, '/call/models_square', '/models')
    models, total, page, page_size = [], None, 0, 50
    while total is None or len(models) < total:
        data = unpack(client.get(cfg['sourceBaseUrl'] + f'/call/models_square?p={page}&num={page_size}&lang=en'))
        count, current_page, size = data.get('total'), data.get('p'), data.get('num')
        if type(count) is not int or not 1 <= count <= 10000 or current_page != page or size != page_size:
            raise ValueError('AIHUBMIX 模型分页结构无效，保留上次资料')
        if total is None:
            total = count
        if count != total:
            raise ValueError('AIHUBMIX 采集期间目录总量变化，保留上次资料')
        items = array(data.get('items'), page_size)
        if len(items) != min(page_size, total - len(models)):
            raise ValueError('AIHUBMIX 模型分页不完整，保留上次资料')
        models.extend(items)
        page += 1
    if len({m.get('model_id') for m in models}) != total:
        raise ValueError('AIHUBMIX 模型分页重复，保留上次资料')
    for model in models:
        # Catalog model_id is source-published; do not substitute display names.
        out.add(model.get('model_id'), '官网公开目录（分组未披露）',
                note='官网完整模型广场目录；来源未披露上游分组。不同规格、促销和退役阶段以官网最新说明为准')
    return out.finish()


def fetch_catalog(client, cfg, remote=None):
    adapter, base = cfg['pricingAdapter'], cfg['sourceBaseUrl']
    if adapter in ['NFTAI 公开报价', 'BuyToken 公开报价', 'Sub2API 人民币公开报价']:
        from .station_partner_catalog import fetch_catalog as fetch_partner
        return fetch_partner(client, cfg)
    if adapter == 'Foxcode 公开模型广场':
        from .station_foxcode_public import fetch_catalog as fetch_foxcode
        return fetch_foxcode(client, cfg)
    if adapter == 'AIGoCode 公开模型广场':
        from .station_aigocode_catalog import fetch_catalog as fetch_aigocode
        return fetch_aigocode(client, cfg)
    if adapter == 'AICodeMirror 公开模型目录':
        from .station_aicodemirror_catalog import fetch_catalog as fetch_aicodemirror
        return fetch_aicodemirror(client, cfg)
    if adapter == 'AIHUBMIX 公开模型广场':
        return aihubmix_catalog(client, cfg)
    if adapter == 'ChatAnywhere 公开模型目录':
        return chatanywhere_catalog(client.post(base + '/api/public/models/prices'), cfg)
    if adapter == 'Sub2API 登录模型广场':
        if remote is None:
            raise ValueError('模型广场需要绑定同站点的 Sub2API 采集账号')
        return sub2_catalog(remote.get('/api/v1/model-plaza'), cfg)
    parser, path = {
        'Sub2API 公开模型广场': (sub2_catalog, '/api/v1/model-plaza'),
        'Sidrune 公开模型广场': (sidrune_catalog, '/api/v1/model-plaza/public'),
        'RightCode 公开报价': (rightcode_catalog, '/models/public'),
        'AuraLink 模型市场': (auralink_catalog, '/customer-api/catalog'),
        'OpenOx 公开模型目录': (openox_catalog, '/api/pricing'),
    }[adapter]
    return parser(client.get(base + path), cfg)
