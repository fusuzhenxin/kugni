"""AICodeMirror's dashboard catalog; reference rates are not relay charges."""
import re

from .station_catalog_adapters import Catalog, array, number

ADAPTER = 'AICodeMirror 公开模型目录'


def parse_catalog(products_raw, models_raw, cfg):
    from .station_sources import plain
    from .station_pricing import fmt
    if not isinstance(products_raw, dict) or products_raw.get('success') is False or not isinstance(models_raw, dict) or models_raw.get('success') is not True:
        raise ValueError('AICodeMirror 模型接口未确认成功，保留上次资料')
    products = {}
    for item in array(products_raw.get('data'), 100):
        code, name = item.get('code'), item.get('displayName')
        if not isinstance(code, str) or not code or code in products or not isinstance(name, str) or not name:
            raise ValueError('AICodeMirror 产品分类标识缺失或重复')
        products[code] = plain(name, 120)
    rows = array(models_raw.get('data'))
    models, bands, seen = [], [], set()
    for row in rows:
        if row.get('isActive') is not True:
            continue
        product, identity = row.get('product'), row.get('modelName')
        if product not in products or not isinstance(identity, str) or not identity.strip():
            raise ValueError('AICodeMirror 缺少型号或产品分类，保留上次资料')
        identity = identity.strip()
        if re.fullmatch(r'_+', identity):
            bands.append(row)
            continue  # These are actual UI continuation rows, never API IDs.
        if (product, identity) in seen:
            raise ValueError('AICodeMirror 重复型号，保留上次资料')
        seen.add((product, identity));models.append(row)
    grouped = {}
    for band in bands:
        description = str(band.get('description') or '')
        matches = [row for row in models if row['product'] == band['product']
                   and description.startswith(row['modelName'].strip() + ' ')]
        if len(matches) != 1:
            raise ValueError('AICodeMirror 分段价格无法精确归属型号，保留上次资料')
        grouped.setdefault((band['product'], matches[0]['modelName'].strip()), []).append(band)
    out = Catalog(cfg, '/api/model-pricing', '/dashboard/pricing')
    for row in models:
        identity, product = row['modelName'].strip(), row['product']
        reference = {'currency': 'USD', 'unit': '百万 Token',
                     'input': number(row.get('inputPrice')), 'output': number(row.get('outputPrice')),
                     'cache': number(row.get('cacheReadPrice')), 'cacheCreation': number(row.get('cacheCreationPrice')),
                     'description': plain(str(row.get('description') or ''), 500)}
        if reference['input'] is None or reference['output'] is None:
            raise ValueError('AICodeMirror 官方参考单价无效，保留上次资料')
        reference['additionalBands'] = [
            {'input': number(b.get('inputPrice')), 'output': number(b.get('outputPrice')),
             'cache': number(b.get('cacheReadPrice')), 'cacheCreation': number(b.get('cacheCreationPrice')),
             'description': plain(str(b.get('description') or ''), 500)}
            for b in grouped.get((product, identity), [])]
        # Classification is a product, not an invented upstream channel.
        out.add(identity, products[product] + ' · 官方参考价', mode='official-reference',
                note='官网官方参考价，实际费用另计登录渠道折扣；未作为中转站实付报价参与比价')
        target = out.rows[-1]
        target['cells'][3] = f'官方参考 ${fmt(reference["input"])} / ${fmt(reference["output"])} · /M'
        if reference['additionalBands']:
            target['cells'][3] += ' · 含上下文分段'
        if reference['cache'] is not None:
            target['cells'][4] = f'官方参考 ${fmt(reference["cache"])} /M'
        target['pricing']['referencePrices'] = reference
    result = out.finish()
    result['warnings'] = ['官网该表为官方参考价，实际价格还需登录后的渠道折扣；未将参考金额作为实付报价']
    result['sourceRowCount'], result['continuationRowCount'] = len(rows), len(bands)
    return result


def fetch_catalog(client, cfg):
    base = cfg['sourceBaseUrl']
    return parse_catalog(client.get(base + '/api/products'), client.get(base + '/api/model-pricing'), cfg)
