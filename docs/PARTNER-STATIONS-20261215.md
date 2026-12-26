# 2026-12-15 新增中转站

新增 Fuel API、NFTAI、BuyToken、真API、Codecat。本地 SQLite 和线上 PostgreSQL 均已收录，官网为跳转地址；品牌图标下载为本地 WebP，后台可编辑站点、报价、采集任务与周期。

| 站点 | 精确型号 | 型号/分组报价行 | 渠道分组 |
| --- | ---: | ---: | ---: |
| Fuel API | 42 | 224 | 未公开，接口要求登录 |
| NFTAI | 103 | 178 | 20 |
| BuyToken | 43 | 125 | 25 |
| 真API | 79 | 157 | 17 |
| Codecat | 82 | 157 | 18 |

数量为采集时快照，不代表所有型号完成独立 Key 实测。

## 计费与来源

- Fuel API：`/api/pricing` 配合 `/api/status` 的公开币种配置。公告直接公开发布；`/api/fuel/channel-status` 返回 401，没有伪造渠道正常状态。
- NFTAI：`/pricing-data.json` 的最终人民币价，不再重复乘 markup 或分组倍率。渠道使用 `/status-data.json`，以 `source_id` 精确关联，不使用 `backend_id`。
- BuyToken：解析官网 `/pricing` 的服务端 HTML。读取人民币最终单价，保留上下文、时段和图片规格限制；不把最低价当作统一单价。`/console/status` 的真实时间桶按北京时间解析。来源只给更新时分，当前状态保持未核验，真实历史条正常展示；6 小时可用率没有冒充 24 小时指标。
- 真API、Codecat：`/api/v1/model-plaza` 是人民币基础单价乘一次公开分组倍率，不沿用通用 Sub2API 的美元标记。状态分别来自 `/api/v1/zhen/status`、`/api/v1/status`。
- 新来源没有将未定义百分位的耗时标为 P50；Codecat 的一般延迟没有标为 TTFT。状态 JSON 缺少或过期的心跳会变为未核验。

每日北京时间 06:40 更新报价，Fuel 同步公告；另为 4 家配置每 15 分钟的公开渠道任务。任务沿用已有 worker、后台权限和日志机制，可暂停或调整周期，不需重新构建前台。特殊计费无法统一换算时日志会提示“部分成功”，原始条件和完整型号保留，连接错误另记 errors。

## 重复执行

```powershell
api/.venv/Scripts/python.exe scripts/collect-partner-stations.py
api/.venv/Scripts/python.exe scripts/enroll-public-stations.py --manifest shared/partner-stations-20261215.json --dry-run
api/.venv/Scripts/python.exe scripts/enroll-public-stations.py --manifest shared/partner-stations-20261215.json
api/.venv/Scripts/python.exe scripts/configure-partner-status-tasks.py
```

采集脚本要求正常的公网 DNS；本地代理的保留网段解析会被既有安全校验拒绝，生产采集已验证成功。重复收录与配置不会覆盖人工修改的邀请地址、站点资料和已有任务设置。后续更新请在后台运行已有任务。

## 验证

报价、状态、历史与已有采集适配器回归共 47 项通过；登录/收录兼容测试与新适配器合计 16 项通过（测试域名使用固定公开 DNS fixture）；补充上下文条件回归 8 项通过。

生产 worker 已再次执行 5 家完整任务及 4 家渠道任务，均无连接或解析 errors。5 个线上详情页与本地图标 HTTP 200，HTML 包含标题、正文与 canonical。部署仅增量覆盖本轮采集适配器，保留既有其他代码与数据库资料。
