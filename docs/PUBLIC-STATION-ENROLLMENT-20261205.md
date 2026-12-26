# 公益站少量收录 · 2026-12-05

本批仅收录 AnyRouter、AgentRouter、薄荷 API、Huan API 四家。依据是公开维护的接入/签到项目、公益 API 导航及可访问的官方资料，不是购买或估算访问量，也不把 GitHub 项目星数当成站点 UV。

| 站点 | 官网 | 选择依据与采集情况 |
| --- | --- | --- |
| AnyRouter | https://anyrouter.top | `millylee/anyrouter-check-in`（本次查询 1460 星）内置站点；`panxunying/ai-coding-welfare`（1472 星）有接入文档。官网元数据接口返回访问验证，未执行绕过；无精确型号计数，采集配置停用。官网图标可公开获取。 |
| AgentRouter | https://agentrouter.org | 同上述两项目收录；公开配置关闭在线充值，已采集 4 个精确型号、19 条公告。当前型号来自官方接口，不沿用旧教程的 Claude 支持范围。 |
| 薄荷 API | https://x666.me | `aceHubert/newapi-ai-check-in`（274 星）明确支持，`kirito8/free-newapi`（372 星）交叉参考；官网指向的介绍页明确为免费公益 API。已采集 52 个型号、3 条公告；官方图标需带正常官网 Referer 请求，已下载并目视排除图床错误占位图。 |
| Huan API | https://ai.huan666.de | 上述签到项目与公益清单均收录。公开配置开启签到、LinuxDO 授权；已采集 4 个型号、8 条公告。 |

公开参考：

- https://github.com/millylee/anyrouter-check-in
- https://github.com/panxunying/ai-coding-welfare
- https://github.com/aceHubert/newapi-ai-check-in
- https://github.com/kirito8/free-newapi
- https://boheapi.668556.xyz （由薄荷官网公开配置指向）
- https://qd.x666.me （薄荷官网介绍页链接的福利入口）

资料清单 `shared/public-stations-20261205.json` 包含自行整理的中英文说明、SEO 标题与描述、原始资料出处、官方图标摘要及公开接口快照。使用官网无推广参数的注册入口，不沿用目录作者的邀请链接。若官网仍使用 New API 的默认图标，就保留其实际提供的标识，不伪造“官方品牌图标”。

列表沿用后台当前支持的常用模型分类，完整的精确型号（含其他开放模型）保存到 `source-pricing`，模型数量按去重 ID 计算。未做收费模型调用；可用率、延迟和分数均不填模拟值。三个公开监控接口都未返回有效监测项，因此不创建正常状态条或历史。

## 操作

```powershell
api/.venv/Scripts/python.exe -X utf8 scripts/enroll-public-stations.py --dry-run
api/.venv/Scripts/python.exe -X utf8 scripts/enroll-public-stations.py
```

脚本不会在应用启动时自动运行；以域名/稳定路径去重，再次执行保留已有运营编辑与排期。图标校验后复制到 `STORAGE_DIR/uploads/public-stations/`。新站放入 `public-service` 分类，后台沿用站点编辑、删除和审计；关联的采集配置在删除站点前需先移除。

AgentRouter、薄荷、Huan 的公开公告与型号更新分别安排在北京时间每日 04:45、04:50、04:55，由现有 `station-sync-tasks` / worker 执行。没有自动注册账号、登录或发起模型计费调用。AnyRouter 需要合法可用的接口访问方式后，运营人员再启用；不会把返回的验证页当成数据。

本批可通过数据导入单独同步至线上，不需要携带本地尚未发布的自动排名代码。数据库、上传目录、任务与公告需一并保留备份。
