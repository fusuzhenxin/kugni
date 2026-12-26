from datetime import timedelta,timezone

import pytest

from app.models import now
from app.station_foxcode_public import parse_catalog,parse_status,STATUS_ADAPTER

CFG={'sourceBaseUrl':'https://fox.example','statusAdapter':STATUS_ADAPTER}


def config():
    return {'success':True,'data':{'config':{'schemaVersion':1,'page':{'enabled':True},
        'groups':[{'key':'anthropic','enabled':True}], 'channels':[
        {'key':'real','name':'Exact route','group':'anthropic','models':['exact-api-id'],
         'quotaMultiplier':.125,'rateLabel':'x8','rmbRateLabel':'¥0.98~2.8 = 1$','uptimeMonitorId':13}]}}}


def test_nominal_prices_and_credit_multiplier_never_become_actual_purchase_cost():
    raw={'success':True,'data':{'pricing':{'exact-api-id':{'times':False,'input':8,'output':40,'cacheWrite':10,'cacheRead':.2}}}}
    row=parse_catalog(config(),raw,CFG)['rows'][0]
    assert row['pricing']['input']is None and row['pricing']['unitVerified']is False
    assert row['pricing']['referencePrices']['input']==8 and row['pricing']['sourceQuotaMultiplier']==.125
    assert '计费标价 $8' in row['cells'][3]


def test_monitor_uses_exact_source_id_and_real_utc_samples_without_assigning_every_model():
    instant=(now()-timedelta(minutes=2)).replace(tzinfo=timezone.utc).isoformat()
    raw={'success':True,'data':{'status':{'publicGroupList':[{'monitorList':[{'id':13,'name':'Different display name'}]}]},
        'heartbeat':{'heartbeatList':{'13':[{'time':instant,'status':1,'ping':1234}]},'uptimeList':{'13_24':.995}}}}
    result=parse_status(raw,config(),CFG);row=result['channels'][0]
    assert row['name']=='Exact route' and row['modelIds']==[]
    assert row['uptime24h']==99.5 and row['history'][0]['latencyMs']==1234
    assert result['modelChannels']==[] and result['heartbeatMaxAgeSeconds']==900


def test_invalid_configuration_and_empty_monitors_preserve_previous_snapshot():
    with pytest.raises(ValueError):
        parse_catalog({'success':False}, {'success':True,'data':{'pricing':{}}},CFG)
    with pytest.raises(ValueError,match='未返回有效监控'):
        parse_status({'success':True,'data':{'status':{'publicGroupList':[]},'heartbeat':{'heartbeatList':{}}}},config(),CFG)
