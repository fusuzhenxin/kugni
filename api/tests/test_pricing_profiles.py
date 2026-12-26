import copy
import pytest
from app.pricing_profiles import comparable
from app.station_pricing import context_price_tiers

BASE = dict(unitVerified=True, currency='USD', unit='百万 Token', input=2, output=8, cache=.2)
TIERS = [dict(minInputTokens=0, maxInputTokens=200000, input=2, output=8, cache=.2),
         dict(minInputTokens=200001, maxInputTokens=None, input=4, output=12, cache=.4)]


@pytest.mark.parametrize('mode', ['sub2api-token', 'rightcode-effective', 'auralink-route'])
def test_adapter_amounts_are_already_effective_and_keep_verified_units(mode):
    assert comparable({**BASE, 'billingMode': mode})
    assert not comparable({**BASE, 'billingMode': mode, 'unitVerified': False})
    assert not comparable({**BASE, 'billingMode': mode, 'currency': 'credits'})
    assert not comparable({**BASE, 'billingMode': mode, 'dynamic': True})


@pytest.mark.parametrize('mode', ['tiered_expr', 'sub2api-token', 'rightcode-effective'])
def test_only_complete_contiguous_context_tiers_are_comparable(mode):
    assert comparable({**BASE, 'billingMode': mode, 'tiers': TIERS})
    assert comparable({**BASE, 'billingMode': mode, 'tiers': [dict(TIERS[0], maxInputTokens=None)]})
    for change in [dict(minInputTokens=200000), dict(minInputTokens=200002), dict(maxInputTokens=300000), dict(input=None), dict(cache=-1)]:
        broken = copy.deepcopy(TIERS)
        broken[1].update(change)
        assert not comparable({**BASE, 'billingMode': mode, 'tiers': broken})
    assert not comparable({**BASE, 'billingMode': mode, 'tiers': 'invalid'})
    assert not comparable({**BASE, 'billingMode': 'credit-reference', 'tiers': TIERS})


def test_single_linear_tier_requires_public_basis_and_full_safe_grammar():
    expression = 'tier("base", p * 8 + c * 24 + cr * .8 + cc * 10)'
    basis = dict(currency='USD', displayExchangeRate=1)
    assert context_price_tiers(expression, .5, basis) == [dict(minInputTokens=0, maxInputTokens=None, input=4, output=12, cache=.4)]
    assert context_price_tiers(expression, .5, None) == []
    for invalid in [expression + ' * param("priority")', expression.replace('p * 8', 'p * 8 + p * 2'), expression.replace('p * 8', 'p * -8'), expression.replace('p * 8', 'p * unknown'), 'tier("base", p * 8)']:
        assert context_price_tiers(invalid, .5, basis) == []


def test_catalog_reference_and_complex_rules_are_never_ranked():
    for mode in ['official-reference', 'catalog', 'credit-reference', 'sub2api-variable', 'group_pricing', 'future-unknown-mode']:
        assert not comparable({**BASE, 'billingMode': mode})
    assert not comparable({**BASE, 'billingMode': 'tiered_expr', 'billingExpression': 'unknown()'})
