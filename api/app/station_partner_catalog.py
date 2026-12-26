"""Provider-published CNY prices; preserve media, time and context restrictions."""
from copy import deepcopy
import re

from bs4 import BeautifulSoup

from .station_catalog_adapters import Catalog, array, number, sub2_catalog


def required_amount(value):
    result = number(value)
    if result is None:
        raise ValueError('来源报价数值无效，保留上次资料')
    return result


def nftai_catalog(raw, cfg):
    from .station_sources import stamp
    if not isinstance(raw, dict) or not stamp(raw.get('synced_at')):
        raise ValueError('NFTAI 报价缺少有效来源时间')
    out = Catalog(cfg, '/pricing-data.json', '/pricing.html')
    for vendor in array(raw.get('vendors'), 100):
        for group in array(vendor.get('groups'), 300):
            for model in array(group.get('models') or []):
                price = model.get('price')
                if not isinstance(price, dict):
                    raise ValueError('NFTAI 缺少模型报价')
                # price is already the public CNY final price. Do not multiply rate/markup again.
                restricted = bool(model.get('peak_price') or model.get('period') not in [None, '', 'allday']
                                  or group.get('category') == 'image')
                tiers = []
                long = model.get('long')
                if long:
                    match = re.fullmatch(r'>\s*(\d+(?:\.\d+)?)\s*([kKmM])', str(long.get('label', '')))
                    if match and isinstance(long.get('price'), dict):
                        boundary = int(float(match[1]) * (1000 if match[2].lower() == 'k' else 1000000))
                        for minimum, maximum, value in [(0, boundary, price), (boundary + 1, None, long['price'])]:
                            tiers.append(dict(minInputTokens=minimum, maxInputTokens=maximum,
                                              input=required_amount(value.get('input')),
                                              output=required_amount(value.get('output')), cache=number(value.get('cache_read'))))
                    else:
                        restricted = True
                simple = not restricted and number(price.get('input')) is not None and number(price.get('output')) is not None
                out.add(model.get('id'), group.get('name'), currency='CNY',
                        input=number(price.get('input')) if simple else None,
                        output=number(price.get('output')) if simple else None,
                        cache=number(price.get('cache_read')) if simple else None,
                        ratio=number(group.get('rate')), tiers=tiers if simple else None,
                        mode='nftai-final-cny', note='官网人民币最终单价，每百万 Token；未再次叠加倍率；时段、多模态规格不作为统一文字单价')
                out.rows[-1]['pricing']['sourcePrices'] = {key: model[key] for key in ['price', 'peak_price', 'period', 'long'] if key in model}
            for media in array(group.get('media') or []):
                out.add(media.get('id'), group.get('name'), currency='CNY', mode='nftai-media',
                        note='图片/视频按规格计费；原始人民币规格价保留，不转换成每百万 Token 单价')
                out.rows[-1]['pricing']['mediaSpecifications'] = array(media.get('specs') or [], 200)
    result = out.finish()
    result['sourceUpdatedAt'] = raw['synced_at']
    return result


def text_price(value):
    value = value.strip().replace(',', '')
    if value in ['—', '-', '']:
        return None
    if not re.fullmatch(r'[¥￥]\s*\d+(?:\.\d+)?', value):
        raise ValueError('BuyToken 人民币报价结构已变化')
    return required_amount(value[1:].strip())


def buytoken_catalog(html, cfg):
    soup = BeautifulSoup(html, 'html.parser')
    if '人民币，每百万 tokens' not in soup.get_text(' ', strip=True):
        raise ValueError('BuyToken 未确认报价币种或单位')
    out = Catalog(cfg, '/pricing', '/pricing')
    rows = soup.select('tr.market-model-row')
    if not 1 <= len(rows) <= 10000:
        raise ValueError('BuyToken 模型报价为空或超出上限')
    for row in rows:
        section = row.find_parent('section', attrs={'data-market-group': True})
        group = section.select_one('.market-group-tag') if section else None
        model = row.select_one('.market-model-name code')
        if not group or not model:
            raise ValueError('BuyToken 精确型号或分组缺失')
        cells = {td.get('data-label'): td.get_text(' ', strip=True) for td in row.find_all('td', recursive=False)}
        if '按张计费' in cells:
            out.add(model.get_text(strip=True), group.get_text(strip=True), currency='CNY',
                    mode='buytoken-image', note='官网图片按规格人民币单价；不作为文字 Token 报价')
            out.rows[-1]['pricing']['sourcePriceNote'] = cells['按张计费'][:2000]
            continue
        if not {'输入', '输出', '缓存读取'} <= cells.keys():
            raise ValueError('BuyToken 报价列不完整')
        detail = row.find_next_sibling('tr')
        # The public summary is a minimum when context/time pricing applies.
        detail_text = detail.get_text(' ', strip=True) if detail and 'market-detail-row' in detail.get('class', []) else ''
        variable = (bool(detail and detail.select_one('.market-detail-sec'))
                    or bool(detail and len(detail.select('.market-detail-us')) > 1)
                    or any(word in detail_text for word in ['长上下文', '输入超过', '高峰', '分时', '阶梯', '>272', '>200', '>128']))
        out.add(model.get_text(strip=True), group.get_text(strip=True), currency='CNY',
                input=text_price(cells['输入']) if not variable else None,
                output=text_price(cells['输出']) if not variable else None,
                cache=text_price(cells['缓存读取']) if not variable else None,
                ratio=number(row.get('data-multiplier')), mode='buytoken-displayed-cny',
                note='官网人民币每百万 Token 分组价格，已包含公开倍率；条件价格保留说明，不取最低价冒充统一单价')
        if variable:
            out.rows[-1]['pricing']['sourcePriceNote'] = detail_text[:4000]
    return out.finish()


def yuan_sub2_catalog(raw, cfg):
    raw = deepcopy(raw)
    for group in array(raw.get('data', raw).get('groups'), 300):
        for model in array(group.get('models')):
            if model.get('pricing') is None:
                # Some published video IDs have no price configuration yet.
                model['pricing'] = {'billing_mode': 'unconfigured'}
    result = sub2_catalog(raw, cfg)
    # These providers explicitly publish CNY base-token-price * group multiplier.
    # Their USD official reference column is separate, not the settlement currency.
    for row in result['rows']:
        row['cells'] = [v.replace('$', '¥') if isinstance(v, str) else v for v in row['cells']]
        row['pricing'].update(currency='CNY', billingMode='sub2api-public-cny',
                              billingScope='官网人民币每百万 Token 报价，已应用分组倍率；不含个人充值赠送与缓存写入费用')
    result.update(currency='CNY', sourceUrl=cfg['sourceBaseUrl'] + '/pricing')
    return result


def fetch_catalog(client, cfg):
    base, adapter = cfg['sourceBaseUrl'], cfg['pricingAdapter']
    if adapter == 'NFTAI 公开报价':
        return nftai_catalog(client.get(base + '/pricing-data.json'), cfg)
    if adapter == 'BuyToken 公开报价':
        return buytoken_catalog(client.text(base + '/pricing'), cfg)
    return yuan_sub2_catalog(client.get(base + '/api/v1/model-plaza'), cfg)
