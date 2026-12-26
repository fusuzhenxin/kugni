"""Keep workspace navigation separate from compatible data modules and RBAC."""
ICONS = {
    'rewards': 'gift', 'redemptions': 'package', 'reward-codes': 'ticket',
    'points-rules': 'coins', 'reviews': 'star', 'feedback': 'message',
    'coding-plans': 'code', 'translations': 'languages',
    'account-sync-runs': 'refresh', 'fingerprint-baselines': 'fingerprint',
    'analytics-funnels': 'filter', 'messages': 'bell', 'mail-deliveries': 'mail',
    'station-source-accounts': 'key', 'collection-runs': 'list',
    'station-sync-runs': 'list', 'executions': 'activity',
}


def configure(modules):
    for key, icon in ICONS.items(): modules[key]['icon'] = icon
    for item in modules.values():
        if item['surface'] != 'platform': continue
        if item['group'] in ['数据分析', '流量统计']: item['group'] = '流量统计'
        if item['key'] in ['rewards', 'redemptions', 'reward-codes', 'points-rules']: item['group'] = '积分与奖品'
        if item['key'] in ['reviews', 'feedback']: item['group'] = '站点与模型'
        if item['key'] in ['settings', 'audit', 'messages', 'mail-deliveries']: item['group'] = '系统设置'
        if item['group'] in ['内容与系统', '内容与导航']: item['group'] = '内容与SEO'
    modules['account-sync-runs'].update(navHidden=True, navParent='probe-accounts', group='中转站测试')
    modules['fingerprint-baselines'].update(navHidden=True, legacy=True,
        description='旧版自建指纹校准资料，仅保留兼容入口；当前公开指纹检测使用 ModelTrace 统计库。')
    modules['coding-plans'].update(navHidden=True, legacy=True,
        description='旧版手工套餐资料，仅保留兼容；当前模型套餐请在“模型套餐”采集目录维护。')
    modules['menus']['fields'] = [
        {**field, 'options': sorted(set(field.get('options', [])) | {m['group'] for m in modules.values()})} if field['key'] == 'parent'
        else {**field, 'options': sorted(set(field.get('options', [])) | set(ICONS.values()))} if field['key'] == 'icon' and field.get('options')
        else field for field in modules['menus']['fields']
    ]
