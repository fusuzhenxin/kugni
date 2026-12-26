"""RBAC catalog declarations for editable test questions and templates."""
def extend(add_module):
    add_module('candy-questions', '糖果测试题库', '/admin/tests/candy-questions/', [
        dict(key='name', label='题目标题', required=True),
        dict(key='category', label='题目分类', type='select', options=['迷惑辨析','数量关系','约束求解','演绎推理'], required=True),
        dict(key='question', label='题目正文', type='textarea', required=True),
        *[dict(key='option'+c, label='选项 '+c, required=True) for c in 'ABCD'],
        dict(key='correctAnswer', label='标准答案', type='select', options=list('ABCD'), required=True),
        dict(key='explanation', label='答案解析', type='textarea', required=True),
        dict(key='sort', label='出题顺序', type='number', help='数字越小越先出题，同序号按创建时间排序。'),
        dict(key='maxTokens', label='回答 token 上限', type='token-limit', inherit=True, help='可继承默认、选择无上限或填写至少 16 的整数。仅用于后台计划，前台用户测试由上游决定输出量。'),
        dict(key='status', label='题目状态', type='select', options=['启用','停用'], required=True),
    ], [('name','题目'),('category','分类'),('correctAnswer','标准答案'),('sort','顺序'),('status','状态')], group='中转站测试')
    add_module('test-prompts', '测试提示词', '/admin/tests/prompts/', [
        dict(key='name', label='配置名称', required=True),
        dict(key='promptTemplate', label='提示词模板', type='textarea', required=True, help='糖果测试保留 {question} 和 {options}；鹈鹕测试保留 {verification_code}。变量由系统替换，其他文字按原样发送。鹈鹕输出仍需为完整 SVG。'),
        dict(key='maxTokens', label='默认输出 token 上限', type='token-limit', required=True, help='无上限表示本站不额外限制；自定义需至少 16。仅用于后台计划，前台用户测试统一无上限。'),
        dict(key='referenceNotes', label='参考答案 / 效果说明', type='textarea', help='后台参考说明，不会作为答案发送给模型。鹈鹕画面仍由读者查看，不自动评分。'),
    ], [('name','测试'),('outputLimitLabel','默认 token 上限'),('updated','最近修改')], ['view','edit'], group='中转站测试')
