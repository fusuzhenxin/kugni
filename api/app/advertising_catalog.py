def configure(modules):
    from .advertising_service import LABELS
    fields = [dict(key='name', label='广告名称', required=True), dict(key='ownerId', label='广告主', source='publishers', type='select'),
              dict(key='placement', label='投放位置', type='select', source='placements', options=list(LABELS), required=True),
              dict(key='description', label='简短介绍'), dict(key='headline', label='兼容旧标题'), dict(key='body', label='详细文案', type='textarea'),
              dict(key='creative', label='广告图片'), dict(key='target', label='跳转地址', type='url', required=True),
              dict(key='start', label='开始日期', type='date', required=True), dict(key='end', label='到期日期（不包含当天）', type='date', required=True),
              dict(key='paused', label='暂停', type='boolean'), dict(key='budget', label='预算', type='number'),
              dict(key='status', label='状态', type='select', options=['草稿', '待审核', '投放中', '已暂停', '已通过', '已驳回', '已结束'])]
    for key in ['campaigns', 'adreview', 'p-campaigns']:
        modules[key]['fields'] = [dict(f) for f in fields if key != 'p-campaigns' or f['key'] != 'ownerId']
        modules[key]['bulkFields'] = ['paused']
    modules['campaigns']['actions'] += ['pause', 'resume', 'bulkPause', 'bulkResume']
    modules['p-campaigns']['actions'] += ['pause', 'resume', 'bulkPause', 'bulkResume']
    modules['orders']['actions'] += ['create', 'edit', 'refund', 'cancel', 'renew', 'apply']
