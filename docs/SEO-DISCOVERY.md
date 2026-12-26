# SEO 与 AI 发现层

`/sitemap.xml` 返回标准 sitemapindex。子地图按 pages、stations、models、plans、content 和 zh/en 拆分，超过 1000 个候选页面时自动分片。地图只列规范页面，不列筛选参数、后台、账户、执行或私有报告。

中文地图从数据库中已发布记录生成，并读取页面的 SEO 禁止索引配置，不逐页渲染。英文普通页面仍使用与 HTML metadata 相同的翻译完整性检查；生成时复用公共数据，结果按分类缓存 120 秒。模型详情沿用公开型号的英文内容检查。后台编辑、上下架及翻译更新经已有失效 outbox 清除相关缓存，中文发布不等待英文翻译。语言对应关系继续由 HTML 的 hreflang 提供。

地图中的 lastmod 使用真实记录更新时间，未提供时间的静态页面省略该字段，不把每次请求时间伪装成修改时间。总索引和 XML 子地图均可独立请求。后台 SEO 巡检支持同域 XML 索引与子地图，有深度、数量、体积限制，不跟随外部或私有路径；XML 自身不会被当成正文页面巡检。

AI 入口使用当前公开数据：

- `/llms.txt`：核心 HTML、Markdown、JSON 入口、当前公开站点数与引用边界。
- `/llms-full.txt`：完整介绍、当前检测方法与当前站点资料。
- `/stations.md`、`/models.md`、`/pricing.md`、`/methodology.md`：对应的可读正文。
- `/data/v1/stations.json`：全部已收录站点的公开字段，精确型号数不使用生态标签数量。
- `/data/v1/models.json`：兼容原有 items 模型生态索引，并增加 catalog 精确型号资料。
- `/data/v1/pricing.json`：仅已公开站点的已发布报价，保留分组、单位和币种，不导出适配器配置或计费规则源码。
- `/data/v1/methodology.json`：与网页工具说明共用的检测方法。
- `/agent-kit/manifest.json`：当前数据日期与只读文档能力说明。

数据从允许公开的字段投影，不导出草稿、隐藏站点、私有配置、API Key、账户、兑换凭证或检测原始证据。发现层读取不会触发模型调用，元数据也不自行计算实测分数。JSON 的 dataAsOf 是公开记录的更新时间，每条来源日期与记录更新时间仍分别保留，不能将其中任何一个当成所有渠道的实时监测时间。

已移除旧的静态 20 家数据和“检测为本地模拟”等过期说明。正式 robots 允许公开 HTML、发现层文档和 JSON，仍禁止 `/api/`、账户与管理入口；AI 文档链接使用可公开读取的文档路径，而不是被 robots 禁止的后台 API。

IP 预览的 Nginx `Disallow: /` 和 `X-Robots-Tag: noindex` 保留，避免收录 IP 副本。2026-12-11 已完成 www.kugni.com 的 DNS、HTTPS、主域名跳转与正式域名抽查；详见 [数据同步与域名验收](DATA-SYNC-AND-DOMAIN-20261211.md)。技术验收不能等同于已经获得搜索引擎收录。

验证覆盖：发布/隐藏变化、草稿和私有字段隔离、未译英文排除、地图去重、分图抓取、数据库查询数量、动态 AI 文档、无 JavaScript 的正文，以及后台巡检的同域边界。
