# 模型价格对比

`/pricing/` 采用“选模型 → 选参考用量 → 比较参考费用”的同一页面。预设日常问答、编程开发、长文写作三份示例 Token 用量，用户不用先理解分组、倍率或计费单位。支持搜索精确模型 ID、自定义输入输出总 Token、输入缓存命中率，以及按次计费的调用次数。预算估算作为可选展开项保留，按选定币种计算参考购买力。

每家中转站在同一币种和单位下仅显示一行，默认选择当前用量下费用最低的固定报价分组；展开后可以选用自己账户可用的分组、核对来源和更新时间。人民币、美元、Token 与按次计费分别比较，不猜测跨币种汇率，不将不同型号合并。输入、输出、缓存单价明确按每百万 Token 展示，右侧显示整份用量的参考费用。

计算保持输入总量包含缓存部分：`普通输入 = 输入总量 × (1 - 缓存命中率)`；缓存读取按相应单价计算。缺少缓存价格且命中率大于零时，费用与预算结果不可计算，仍可查看输入输出单价。空输入、负数、非法数值不当成零；零费用报价不会推导无限预算购买力。

自动采集通过 New API 的公开 `/api/status` 确认标准 500000 额度单位及显示币种。公开界面中 `金额 = 额度 / quota_per_unit × 显示汇率`；Token 请求以 `Token × 模型倍率` 消耗额度。因此标准配置下 1 倍率每百万 Token 基准为 `2 × 显示汇率`。USD 使用明确的美元基准；CNY 必须公开有效的 `usd_exchange_rate`；CUSTOM 只识别明确的 CNY/RMB/USD/US$ 标识和有效的自定义汇率。未知额度方案、模糊货币符号或缺失汇率保持未确认。手工维护的币种与基准不会被其他币种覆盖。

自动依据、来源与核实时间保存在 `source-pricing.priceBasis`。固定模型和分组价格才换算金额，动态表达式不执行。对标准 New API 的纯输入长度二档规则，只用完整语法匹配读取已公开的数字单价（p/c/cr/cc/cc1h/cc12h 的线性加法），依据所填单次输入上下文选择档位；272000 与 272001 等边界分别测试。包含服务优先级、未知变量、其他条件或运算的规则仍保留原文，不参与估算。上下文条件在结果中明确展示，缓存写入未加入示例费用。未明确配置的零模型价格不宣传成免费；明确为零的分组倍率保留真实零值。缺少币种单位或仅有原始倍率的来源放入默认折叠的资料区，排除出费用排名。后台采集字段仍允许手动覆盖已核实基准。

公开报价接口仅提供金额、单位和必要计费类型；内部完整规则与任意适配器字段不会进入该接口。首页继续使用摘要，完整报价只用于价格页及原有需要它的模型详情页。页面保持服务端正文、中文/英文、原 canonical 与 sitemap 路径。

验证：`node scripts/test-pricing.mjs`、`node scripts/test-public-payload.mjs`、`api/tests/test_station_pricing.py`、`api/tests/test_public_pricing.py`、`api/tests/test_station_models.py`、`web/tests/pricing-comparison.spec.ts`。`gpt-price-ui-fixture` 是本地浏览器测试记录，不写入正式数据库。实际费用还受分组资格、充值优惠、缓存写入和长上下文阶梯影响，参考费用不等于最终账单。

标准 tier() 单位依据：New API [pkg/billingexpr/settle.go](https://github.com/QuantumNous/new-api/blob/main/pkg/billingexpr/settle.go) 将表达式结果按 `exprOutput / 1_000_000 × QuotaPerUnit` 结算，再应用分组倍率；[service/tiered_settle.go](https://github.com/QuantumNous/new-api/blob/main/service/tiered_settle.go) 说明输入、缓存子项的语义。本站只解析受支持的静态数据形态，不运行来源表达式。
