"""Provision a dedicated probe token through an already authorized console."""
from sqlalchemy import select
from fastapi import HTTPException
from .models import Record, Credential, now
from .security import encrypt
from .station_source_auth import account_client
from .testing import discover_models


def provision(db, account):
    if account.module != 'station-source-accounts' or account.status != '启用':
        raise HTTPException(409,'采集账号不可用')
    if account.data.get('adapter')=='Sub2API':
        return provision_sub2(db,account)
    if account.data.get('adapter') not in ['New API','Yomi API']:
        raise HTTPException(409,'此账号系统尚未适配测试令牌接口')
    remote=account_client(account.id)
    profile=remote.get('/api/user/self')
    if not isinstance(profile,dict) or type(profile.get('quota')) not in [int,float] or profile['quota']<=0:
        raise HTTPException(409,'账号无可用余额，不充值、不发起付费检测')
    name='KUGNI-PROBE-'+str(account.data['station'])[:16]
    groups=remote.get('/api/user/self/groups')
    available=list(groups)if isinstance(groups,dict)else []
    group='auto'if 'auto'in available else next((g for g in available if g!='default'),'default')
    tokens=[]
    for page in range(1,6):
        data=remote.get(f'/api/token/?p={page}&page_size=100&size=100')
        items=data.get('items',data.get('data',[]))if isinstance(data,dict)else data
        if not isinstance(items,list):raise HTTPException(409,'令牌列表格式不受支持')
        tokens.extend(t for t in items if t.get('name')==name)
        if len(items)<100:break
    if not tokens:
        result=remote.request_raw('POST','/api/token/',{'name':name,'group':group,'unlimited_quota':False,'remain_quota':500000,'expired_time':-1,'model_limits_enabled':False,'model_limits':'','allow_ips':''})
        remote.unpack(result)
        data=remote.get('/api/token/?p=1&page_size=100&size=100')
        items=data.get('items',data.get('data',[]))if isinstance(data,dict)else data
        tokens=[t for t in items if t.get('name')==name]
    if len(tokens)!=1:raise HTTPException(409,'未找到唯一专用探测令牌，请核对站方令牌列表')
    token=tokens[0]
    if token.get('status',1)!=1:raise HTTPException(409,'专用探测令牌已停用，不自动恢复')
    if token.get('group','') in ['', 'default'] and group!='default':
        remote.unpack(remote.request_raw('PUT','/api/token/',{'id':token['id'],'name':name,'group':group,'expired_time':token.get('expired_time',-1),'remain_quota':token.get('remain_quota',0),'unlimited_quota':token.get('unlimited_quota',False),'model_limits_enabled':False,'model_limits':'','allow_ips':''}))
    secret=token.get('key','')
    if not secret or '*'in secret or '•'in secret:
        revealed=remote.unpack(remote.request_raw('POST',f"/api/token/{int(token['id'])}/key"))
        secret=revealed.get('key','')if isinstance(revealed,dict)else revealed
    if not isinstance(secret,str)or len(secret)<8 or '*'in secret or '•'in secret:raise HTTPException(409,'站方未提供完整专用令牌')
    if not secret.startswith('sk-'):secret='sk-'+secret
    key=db.scalar(select(Record).where(Record.module=='test-keys',Record.slug=='source-probe-'+account.id))
    if not key:
        key=Record(module='test-keys',slug='source-probe-'+account.id,name=account.name+' · 专用实测',status='启用',owner_id=account.owner_id)
        db.add(key);db.flush()
    key.data={**key.data,'station':account.data['station'],'baseUrl':account.data['baseUrl'],'protocols':['OpenAI Chat Completions','OpenAI Responses'],'sourceAccountId':account.id,'remoteTokenId':token['id'],'provisionedAt':now().isoformat()}
    credential=db.get(Credential,key.id)
    if not credential:credential=Credential(id=key.id);db.add(credential)
    credential.encrypted_secret=encrypt(secret);credential.fingerprint='••••'+secret[-4:]
    db.flush()
    discover_models(db,key)
    return key


def provision_sub2(db,account):
    remote=account_client(account.id)
    profile=remote.get('/api/v1/auth/me')
    if type(profile.get('balance'))not in [int,float]or profile['balance']<=0:
        raise HTTPException(409,'账号无可用余额，不充值、不发起付费检测')
    groups=remote.get('/api/v1/groups/available')
    if not isinstance(groups,list):raise HTTPException(409,'可用分组列表格式不受支持')
    group=next((g for g in groups if g.get('platform')=='openai'and 'image'not in g.get('name','').lower()and 'gpt'in g.get('name','').lower()),None)
    if not group:raise HTTPException(409,'账号没有可核验的 OpenAI 文本分组')
    name='KUGNI-PROBE-'+str(account.data['station'])[:16]
    existing=remote.get('/api/v1/keys?page=1&page_size=100')
    tokens=[t for t in existing.get('items',[])if t.get('name')==name]
    if len(tokens)>1:raise HTTPException(409,'专用探测令牌名称冲突')
    token=tokens[0]if tokens else remote.unpack(remote.request_raw('POST','/api/v1/keys',{'name':name,'group_id':group['id'],'quota':1}))
    if token.get('status','active')!='active':raise HTTPException(409,'专用令牌已停用，不自动恢复')
    secret=token.get('key')or token.get('api_key')
    if not isinstance(secret,str)or len(secret)<8 or '*'in secret or '•'in secret:raise HTTPException(409,'站方未返回完整专用令牌')
    key=db.scalar(select(Record).where(Record.module=='test-keys',Record.slug=='source-probe-'+account.id))
    if not key:
        key=Record(module='test-keys',slug='source-probe-'+account.id,name=account.name+' · '+group['name']+' · 实测',owner_id=account.owner_id,status='启用');db.add(key);db.flush()
    key.data={**key.data,'station':account.data['station'],'baseUrl':account.data['baseUrl'],'protocols':['OpenAI Chat Completions','OpenAI Responses'],'sourceAccountId':account.id,'sourceProbeGroup':group['name'],'remoteTokenId':token['id'],'provisionedAt':now().isoformat()}
    credential=db.get(Credential,key.id)
    if not credential:credential=Credential(id=key.id);db.add(credential)
    credential.encrypted_secret=encrypt(secret);credential.fingerprint='••••'+secret[-4:];db.flush();discover_models(db,key)
    return key
