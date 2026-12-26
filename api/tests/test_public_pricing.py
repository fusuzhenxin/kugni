from sqlalchemy import select
from app.db import SessionLocal
from app.models import Record


def test_public_comparison_receives_safe_structured_amounts_without_internal_rules(client):
    with SessionLocal() as db:
        station = db.scalar(select(Record).where(Record.module == 'stations', Record.slug == 'aicodemirror'))
        source = Record(module='source-pricing', slug=station.slug, name=station.name, status='已发布', data={
            'station': station.slug, 'dataAsOf': '2026-12-04', 'billingRules': {'private': 'not-for-public'},
            'rows': [
                {'cells': ['gpt-check', 'standard', '1x', '¥2 / ¥8', '¥0'], 'private': 'internal',
                 'pricing': {'currency': 'CNY', 'unit': '百万 Token', 'input': 2, 'output': 8, 'cache': 0,
                             'unitVerified': True, 'billingMode': 'ratio', 'secret': 'never-expose'}},
                {'cells': ['gpt-check', 'ratio', '1x', '输入 5× / 输出 5×', '—'],
                 'pricing': {'unitVerified': False, 'input': 999, 'currency': 'CNY', 'billingMode': 'group_pricing',
                             'billingExpression': 'private-large-expression', 'secret': 'never-expose'}},
            ],
        })
        db.add(source)
        db.commit()
    result = next(r for r in client.get('/api/v1/public/pricing/').json()['source'] if r['station'] == station.slug)
    assert 'billingRules' not in result
    first, second = result['rows']
    assert 'private' not in first and 'secret' not in first['pricing']
    assert first['pricing']['input'] == 2 and first['pricing']['cache'] == 0
    assert first['pricing']['unitVerified'] is True
    assert second['pricing'] == {'unitVerified': False, 'billingMode': 'group_pricing', 'dynamic': True}
    summary = next(r for r in client.get('/api/v1/public/pricing/?summary=true').json()['source'] if r['station'] == station.slug)
    assert not summary['rows'] and 'billingRules' not in summary


def test_public_context_prices_expose_only_structured_tier_amounts(client):
    tiers = [
        {'minInputTokens': 0, 'maxInputTokens': 272000, 'input': 2, 'output': 8, 'cache': .2, 'internal': 'private'},
        {'minInputTokens': 272001, 'maxInputTokens': None, 'input': 4, 'output': 12, 'cache': .4},
    ]
    with SessionLocal() as db:
        db.add(Record(module='source-pricing', slug='tier-projection', name='Tier projection', status='已发布', data={
            'station': 'aicodemirror', 'rows': [{'cells': ['gpt-tier', 'standard', '1x', 'tiered', '—'],
            'pricing': {'currency': 'CNY', 'unit': '百万 Token', 'input': 2, 'output': 8,
                'unitVerified': True, 'billingMode': 'tiered_expr', 'billingExpression': 'private expression',
                'billingScope': 'standard context tiers', 'tiers': tiers}}],
        }))
        db.commit()
    source = next(s for s in client.get('/api/v1/public/pricing/').json()['source'] if s['slug'] == 'tier-projection')
    price = source['rows'][0]['pricing']
    assert price['dynamic'] is False and price['tiers'][1]['maxInputTokens'] is None
    assert price['tiers'][0]['input'] == 2 and 'internal' not in price['tiers'][0]
    assert 'billingExpression' not in price and price['billingScope'] == 'standard context tiers'
