"""Editorial controls for the website announcement and reward storefront."""


def extend(catalog, add):
    add('site-announcement', '全站弹窗公告', '/admin/content/announcement/', [
        dict(key='name', label='公告标题', required=True),
        dict(key='body', label='公告正文', type='textarea'),
        dict(key='date', label='显示日期', type='date'),
        dict(key='icon', label='公告图标', type='upload'),
        dict(key='theme', label='主题色', type='select', options=['品牌蓝', '暖橙', '清新青']),
        dict(key='buttonText', label='按钮文字'), dict(key='buttonUrl', label='按钮链接'),
        dict(key='delaySeconds', label='进入页面后延迟（秒）', type='number'),
        dict(key='repeatMode', label='重复弹出规则', type='select', options=['同一版本仅一次', '每次浏览会话', '每隔一段时间', '每次进入页面']),
        dict(key='repeatHours', label='重复间隔（小时）', type='number'),
        dict(key='scope', label='展示页面', type='select', options=['全部公开页面', '仅首页', '首页和积分中心']),
        dict(key='start', label='开始日期', type='date'), dict(key='end', label='结束日期', type='date'),
        dict(key='status', label='弹窗开关', type='select', options=['停用', '启用']),
    ], [('name', '公告'), ('status', '开关')], ['view', 'edit'], group='内容与导航')
    modules = {m['key']: m for m in catalog['modules']}
    modules['site-announcement'].update(kind='announcement', icon='bell', description='编辑内容并实时预览，设置弹出延迟、频率和有效期；保存后更新前台。')
    modules['rewards'].update(description='配置奖品展示、限兑与发放方式，实时预览；自动发码按每次所需数量分配完整兑换码。', icon='gift')
    modules['rewards']['fields'] = [
        dict(key='name', label='奖品名称', required=True), dict(key='slug', label='奖品编号'),
        dict(key='brand', label='品牌'), dict(key='badge', label='角标'),
        dict(key='description', label='奖品说明', type='textarea'),
        dict(key='icon', label='奖品图标', type='upload'), dict(key='image', label='宣传图', type='upload'),
        dict(key='cost', label='所需积分', type='number', required=True),
        dict(key='perUserLimit', label='每人总限兑', type='number', help='0 或留空为不限；不含已取消的兑换。'),
        dict(key='dailyLimit', label='每人每日限兑', type='number'),
        dict(key='deliveryMode', label='发放方式', type='select', options=['人工发放', '自动发码']),
        dict(key='stockMode', label='库存方式', type='select', options=['限量', '不限量']),
        dict(key='stock', label='可兑换份数', type='number'),
        dict(key='codesPerRedemption', label='每次发放兑换码数量', type='number'),
        dict(key='codes', label='追加兑换码', type='textarea', help='每行一枚，最多100枚。仅追加，不会显示或覆盖已有兑换码。'),
        dict(key='codeExpires', label='本批兑换码到期日', type='date'),
        dict(key='end', label='兑换截止日期', type='date'), dict(key='deadlineNote', label='截止说明'),
        dict(key='redemptionUrl', label='兑换后显示的地址'),
        dict(key='instructions', label='兑换后使用说明', type='textarea'),
        dict(key='status', label='上架状态', type='select', options=['停用', '启用']),
    ]
    modules['rewards']['columns'] = [dict(key=k, label=v) for k, v in [('name', '奖品'), ('brand', '品牌'), ('cost', '积分'), ('stock', '可兑换份数'), ('deliveryMode', '发放'), ('status', '状态')]]
