"""Shared allowlist for normalized prices; unknown billing rules stay unranked."""
import json
import math
from pathlib import Path

PROFILES = json.loads((Path(__file__).resolve().parents[2] / 'shared' / 'pricing-profiles.json').read_text(encoding='utf-8'))


def amount(value):
    return type(value) in [int, float] and math.isfinite(value) and 0 <= value <= 1e12


def valid_tiers(tiers):
    if not isinstance(tiers, list) or not 1 <= len(tiers) <= 100:
        return False
    minimum = 0
    for index, tier in enumerate(tiers):
        if not isinstance(tier, dict) or type(tier.get('minInputTokens')) is not int or tier['minInputTokens'] != minimum:
            return False
        upper = tier.get('maxInputTokens')
        if index == len(tiers) - 1:
            if upper is not None: return False
        elif type(upper) is not int or not max(1, minimum) <= upper <= 10**12:
            return False
        if not all(amount(tier.get(key)) for key in ['input', 'output']): return False
        if tier.get('cache') is not None and not amount(tier['cache']): return False
        minimum = upper + 1 if upper is not None else 0
    return True


def comparable(price):
    if price.get('unitVerified') is not True or price.get('currency') not in ['CNY', 'USD']:
        return False
    mode = price.get('billingMode')
    token = price.get('unit') in ['百万 Token', '千 Token']
    tiers = price.get('tiers')
    tiered = token and mode in PROFILES['tierModes'] and valid_tiers(tiers)
    if tiers and not tiered: return False
    if not tiered and mode not in [None, '', *PROFILES['simpleModes']]: return False
    if (price.get('billingExpression') or price.get('dynamic')) and not (tiered and mode == 'tiered_expr'):
        return False
    if price.get('cache') is not None and not amount(price['cache']): return False
    return (token and amount(price.get('input')) and amount(price.get('output'))
            or price.get('unit') == '次' and amount(price.get('pricePerCall')))
