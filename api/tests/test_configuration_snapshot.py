from app.configuration_snapshot import from_catalog


def test_configuration_refresh_never_creates_live_observations_or_rates():
    source={'collectedAt':'2026-12-11T01:00:00','sourceUrl':'https://example.com/api/pricing','rows':[{'cells':['model-a','public']},{'cells':['model-a','public']},{'cells':['model-b','public']}]}
    value=from_catalog(source,'https://example.com')
    assert value['historyKind']=='configuration'
    assert value['expiresAt']=='2026-12-12T01:00:00'
    assert value['channels'][0]['modelIds']==['model-a','model-b']
    assert value['channels'][0]['status']=='配置开放'
    assert not {'history','latency','availability','uptime24h'}&value['channels'][0].keys()
    assert from_catalog({'rows':source['rows']},'https://example.com')is None
