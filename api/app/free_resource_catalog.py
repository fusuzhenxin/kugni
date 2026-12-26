def extend(add_module):
    from .free_resources import CATEGORIES
    common = [
        dict(key='name', label='资源名称', required=True),
        dict(key='vendor', label='平台或品牌'),
        dict(key='image', label='品牌图片', type='image', help='来源图片自动下载到本地，可上传替换或移除；选择“保留人工修改”后采集不会覆盖。'),
        dict(key='resourceCategory', label='资源分类', type='select', required=True, options=CATEGORIES),
        dict(key='benefit', label='免费内容与额度', type='textarea', required=True),
        dict(key='summary', label='内容说明', type='textarea'),
        dict(key='eligibility', label='领取条件', type='textarea'),
        dict(key='validity', label='有效期与限制', type='textarea'),
        dict(key='url', label='领取地址', type='url', required=True),
        dict(key='starts', label='开始日期', type='date'),
        dict(key='expires', label='截止日期', type='date', help='包含当天，按北京时间判断；未知可留空。'),
        dict(key='sort', label='排序权重', type='number', help='数字越大越靠前。'),
        dict(key='status', label='展示状态', type='select', required=True, options=['已发布', '草稿', '已结束', '来源已移除']),
    ]
    for key, title, path in [('free-resources', '免费羊毛管理', '/admin/content/free-resources/'), ('free-codes', '免费兑换码管理', '/admin/content/free-codes/')]:
        fields = [dict(f) for f in common]
        if key == 'free-codes':
            fields.insert(8, dict(key='code', label='公开兑换码', required=True, help='公开促销码，用户复制后前往官方兑换；不是积分奖品库存。'))
        add_module(key, title, path, fields,
                   [('name', '资源'), ('resourceCategory', '分类'), ('vendor', '平台'), ('status', '状态'), ('collectedAt', '采集时间')],
                   ['create', 'view', 'edit', 'delete'], group='内容与SEO')
    add_module('lottery-rounds', '免费抽奖管理', '/admin/content/lottery/', [
        dict(key='name', label='轮次名称', required=True),
        dict(key='description', label='活动说明', type='textarea'),
        dict(key='mode', label='活动模式', type='select', required=True, options=['演示活动', '正式活动'], help='演示不扣积分、不发真实奖品；有参与记录后锁定规则。'),
        dict(key='prizeName', label='奖品名称', required=True),
        dict(key='prizeValue', label='单份奖品说明', required=True),
        dict(key='prizeCount', label='奖品份数', type='number', required=True),
        dict(key='cost', label='每次消耗积分', type='number', required=True, help='0 表示免费；演示模式始终不扣分。'),
        dict(key='perUserLimit', label='每人参与上限', type='number', required=True),
        dict(key='startsAt', label='报名开始（北京时间）', type='datetime', required=True),
        dict(key='closesAt', label='报名截止（北京时间）', type='datetime', required=True),
        dict(key='drawAt', label='开奖时间（北京时间）', type='datetime', required=True),
        dict(key='publishAt', label='结果公开（北京时间）', type='datetime', required=True),
        dict(key='prizeCodes', label='奖品兑换码（选填）', type='textarea', help='每行一份，须等于奖品份数；加密保存，仅中奖用户可见。留空由管理员线下发放；编辑留空保留原库存。'),
        dict(key='status', label='状态', type='select', required=True, options=['草稿', '已发布']),
    ], [('name', '抽奖轮次'), ('mode', '模式'), ('phase', '进度'), ('prizeCount', '奖品数'), ('participantCount', '参与人数'), ('totalTickets', '总份额'), ('drawAt', '开奖时间')],
    ['create', 'view', 'edit', 'delete', 'draw', 'cancel'], group='内容与SEO')
