# 社区与指定站点补充 · 2026-12-06

本批补充 5 家：肖恩 AI、老张 API、我的贾维斯、君の公益（慕鸢）、ChatAnywhere。按实际免费范围分类，不将付费服务笼统标为纯公益。

| 站点 | 官网 | 收录依据及分类 |
| --- | --- | --- |
| 肖恩 AI | https://go.toter.me | 当前官网说明注册赠 5000 点、每日签到，另有付费套餐。作为带免费额度的商业服务，加入公益入口及新用户赠额分类。品牌词可检索到独立工具导航及社区目录。旧 `free.supxh.xin` 与历史型号不作实时来源。 |
| 老张 API | https://api.laozhang.ai | 官网和文档明确预付余额、按量/按次计费与企业接入。归商业站、企业分类。当前公告称个人自助注册受限，企业需联系站方申请；不宣传为免费公益。 |
| 我的贾维斯 | https://api.aijws.com | 公开品牌页索引和目录可交叉确认名称、域名及 GPT/Claude 方向。归商业站，不贴未核实的公益/企业稳定标签。自动访问受验证限制，不复制目录的历史价格、分数或可用率。 |
| 君の公益（慕鸢） | https://muyuan.do | LinuxDO 近况主题、当前官方模型/状态/登录页面交叉核对。当前有公益 GPT 分组与 LinuxDO 授权，不把旧 Claude/Gemini 支持范围当成实时目录。 |
| ChatAnywhere | https://chatanywhere.tech | 官方 `GPT_API_free` 项目本次查询 47237 Star，是社区关注度较高的免费 API 项目。商业站带个人非商业免费方案，加入公益入口分类；免费与付费模型范围分别说明。 |

## 公开证据

- 肖恩当前官网：https://go.toter.me/
- 独立工具导航：https://www.yjdh.com/sites/5317.html
- 老张官网：https://www.laozhang.ai/
- 老张官方文档：https://docs.laozhang.ai/
- 老张当前公告：https://api.laozhang.ai/api/notice
- 我的贾维斯品牌页：https://web.aijws.com/
- 公开目录用于入口及默认系统图标交叉核对：https://www.veridrop.cn/
- LinuxDO 主题（搜索索引可见）：https://linux.do/t/topic/1811633
- 慕鸢当前模型：https://muyuan.do/models
- 慕鸢当前状态：https://muyuan.do/status
- 慕鸢 LinuxDO 登录：https://muyuan.do/login
- 社区历史说明：https://gongyizhan.com/site/muyuan/
- ChatAnywhere 官方项目：https://github.com/chatanywhere/GPT_API_free
- ChatAnywhere 官方状态：https://status.chatanywhere.tech/status/chatanywhere

LinuxDO 站内搜索遇到访问验证，未绕过，也未取得实时主题浏览、点赞或站点 UV。搜索结果数量不是实际搜索量。GitHub Star 仅代表项目关注度，不能据此承诺站点“高流量”。未采用第三方页的推广码、未经验证的健康率或模型分数。

## 资料与采集

资料清单：`shared/community-stations-20261206.json`。包括独立整理的中英文说明、SEO 标题与描述、分类、公开证据、本地图片摘要，以及已规范化的来源快照。图标统一校验并转换为本地 WebP；我的贾维斯目前只能取得公开目录提供的 Sub2API 默认标识，不声称它是独立品牌商标。

老张已采集 242 个精确型号、1 条当前公告、32 个来源监测项。已有 New API 适配器未将无可靠心跳校验的监测项标为已核验正常，也不生成本站实测分数。计划北京时间每日 05:10 更新公告、型号报价和来源状态。

ChatAnywhere 已接入官方 Uptime Kuma，保存 7 个带心跳时间的监测项，计划每日 05:15 更新。免费额度规则来自官方 README；完整型号接口需要 Key，型号总数留空，不把付费目录当成免费目录。

肖恩和慕鸢现在采用自定义系统，标准 New API 报价/公告接口不存在；我的贾维斯受访问验证限制。这三家保存资料与限制说明，不创建必然报错的定时任务。无自动注册、账号登录、模型计费调用或验证绕过。

## 重复导入与线上同步

```powershell
api/.venv/Scripts/python.exe -X utf8 scripts/enroll-public-stations.py --manifest shared/community-stations-20261206.json --dry-run
api/.venv/Scripts/python.exe -X utf8 scripts/enroll-public-stations.py --manifest shared/community-stations-20261206.json
```

按稳定路径和域名去重，重复执行保留运营已修改的站点及排期。沿用后台站点编辑、删除、采集任务管理与审计。本批只同步资料、图片与采集配置，线上应用版本保持不变，不携带本地尚未发布的自动排名等代码。同步前备份生产数据库及上传文件。
