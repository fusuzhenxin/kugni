# AICodeMirror 模型广场采集 · 2026-12-07

按站主提供的 `https://www.aicodemirror.ai/dashboard/pricing` 重新核查。此前仅检查通用 `/api/pricing`，未定位独立报价页，已纠正为已接入。

浏览器使用已授权账号能正常登录并显示 ClaudeCode、Codex、Gemini、Grok 四类报价。直接服务器登录及 NextAuth 接口遇 Cloudflare 验证，但实际页面脚本使用的两个目录接口公开可读，不需要登录：

- `/api/products`：产品分类。
- `/api/model-pricing`：准确型号与官方参考单价。

当前来源共 44 条有效记录，其中 31 款准确型号、13 条长上下文续行。型号分别为 ClaudeCode 13、Codex 8、Gemini 6、Grok 4；`_`、`__` 等续行按描述中的精确型号归属保留为分段参考价，不当作新模型，也不推测互相矛盾的上下文边界。

页面单价为官方参考美元价，并非 AICodeMirror 最终实付价。渠道折扣 `/api/channels?product=...` 需要登录，当前尚未自动同步；参考报价明确标注，`unitVerified=false`，不参与实付价格计算。官方缓存读写价和额外上下文价格保留在结构化参考资料中。

后台新增「AICodeMirror 模型广场采集」，每天北京时间 07:35 更新。正常常驻 worker 已完成首次运行并写入 PostgreSQL；失败、空目录、重复型号或续行无法精确归属时保留旧资料。原公开监测任务仍保留 9 个分组和 9 条精确型号监测。

20 项相关后端测试通过；线上验证了公开模型分页、详情数据、现有渠道记录及服务端 HTML 的模型数量、参考价标签与 canonical。核查记录已经更新。最新完整自动模型目录覆盖为 40 家，渠道/服务监测仍为 21 家。

发布：`20261207-aicodemirror-catalog-01`，仅更新目录适配注册与新增 AICodeMirror 解析模块。部署前备份：`kugni-20261207T073408Z.tgz`。运行证据：`verification/aicodemirror-catalog-20261207.json`。
