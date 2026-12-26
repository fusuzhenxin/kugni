import { modelBrand, renderModelField } from "../model-catalog.mjs";
import {
  pricingUsage,
  providerPriceGroups,
  budgetCapacity,
} from "../pricing-quotes.mjs";
import { paginateItems } from "../pagination.mjs";
import { sourceDate } from "./station-source-ui.mjs";
import { comparisonModelCatalog } from "../pricing-models.mjs";

export function pricingComparison({
  rows,
  modelCatalog,
  modelAliases,
  sites,
  view,
  query,
  locale,
  icon,
  logo,
  esc,
  page,
}) {
  const en = locale === "en";
  const t = (zh, english) => (en ? english : zh);
  const sourceRecords = rows.flatMap((r) => {
    const site = sites.find((s) => s.id === r.stationId);
    return site
      ? [{ ...r, site, stationName: site.name, domain: site.domain }]
      : [];
  });
  const { models, records, unmappedCount } = comparisonModelCatalog(
    modelCatalog,
    modelAliases,
    sourceRecords,
  );
  const defaultModel =
    [...models].sort(
      (a, b) =>
        b.verifiedCount - a.verifiedCount || b.stationCount - a.stationCount,
    )[0]?.id || "";
  const requested = new URLSearchParams(query).get("model");
  const family = ["GPT", "Claude", "Gemini", "DeepSeek"].includes(requested)
    ? requested
    : "";
  const state = {
    model: family
      ? models.find((m) => modelBrand(m.id)?.key === family)?.id || requested
      : requested || defaultModel,
    query: "",
    scenario: "daily",
    sort: "total",
    page: 1,
    budget: 100,
    budgetCurrency: "CNY",
    ...view.quote,
  };
  const unavailableSelection =
    state.model && !models.some((m) => m.id === state.model) ? state.model : "";
  if (unavailableSelection) state.model = "";
  const usage = pricingUsage(state);
  const all = records.filter((r) => r.model === state.model);
  const search = String(state.query || "")
    .trim()
    .toLowerCase();
  const matched = all.filter((r) =>
    `${r.stationName} ${r.domain} ${r.group}`.toLowerCase().includes(search),
  );
  const groups = providerPriceGroups(
    matched,
    usage,
    state.selectedGroups,
    state.sort,
  );
  const verifiedSites = new Set(matched.filter(r => r.verified).map(r => r.stationId));
  const unknown = matched.filter(r => !r.verified);
  const fullyUnknownSites = new Set(unknown.filter(r => !verifiedSites.has(r.stationId)).map(r => r.stationId));
  const unknownSites = [...new Set(unknown.map((r) => r.stationId))];
  const available = new Set(
    all.filter((r) => r.verified).map((r) => r.stationId),
  ).size;
  const currencyName = (code) =>
    code === "CNY"
      ? t("人民币报价", "CNY quotes")
      : t("美元账面报价", "USD billing quotes");
  const number = (v) =>
    Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const tokens = (v) =>
    en
      ? number(v) + " tokens"
      : v >= 10000
        ? number(v / 10000) + " 万 Token"
        : number(v) + " Token";
  const money = (n, code) =>
    n == null
      ? "—"
      : (code === "CNY" ? "¥" : "$") +
        Number(n).toLocaleString("en-US", { maximumFractionDigits: 6 });
  const totalMoney = (n, code) =>
    n == null
      ? "—"
      : (code === "CNY" ? "¥" : "$") +
        Number(n).toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: n > 0 && n < 0.01 ? 6 : 2,
        });
  const safeUrl = (value) => {
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  };
  const input = (name, label, value, max) =>
    `<label><span>${label}</span><input type="number" name="${name}" aria-label="${label}" value="${esc(value ?? "")}" min="0" max="${max}" step="${name === "cacheHit" ? "0.1" : name === "budget" ? "0.01" : "1"}" inputmode="decimal"></label>`;
  function snapshotPrices() {
    const modelField = renderModelField(
      models.map((m) => ({
        id: m.id,
        name: m.name,
        brand: m.brand,
        label: `${m.id} · ${m.verifiedCount} ${t("家可比", "comparable providers")}`,
      })),
      {
        id: "cost-model",
        value: state.model,
        label: t("选择模型", "Choose model"),
        allowCustom: false,
        placeholder: t(
          "搜索标准模型名称或 ID",
          "Search standard model names or IDs",
        ),
        hint: t(
          "默认展示近180天发布的标准型号，停用型号不参与；站方别名需核对映射",
          "Recent standard models released within 180 days; retired models are excluded. Provider aliases need reviewed mappings.",
        ),
      },
    );
    return page(`<section class="cost-page price-compare"><header class="pc-heading"><span class="pc-heading-icon">${icon("compare")}</span><div><h1>${t("模型价格对比", "Model price comparison")}</h1><p>${t("选模型 → 选参考用量 → 看哪家费用更低", "Choose a model → choose usage → compare provider costs")}</p></div></header>
      <form id="price-form" class="pc-controls"><div class="pc-control-top"><label class="pc-model"><span><b>1</b> ${t("选择标准模型", "Choose standard model")}</span>${modelField}</label><div class="pc-scenarios"><span><b>2</b> ${t("选择参考用量", "Choose sample usage")}</span><div role="group" aria-label="${t("参考用量", "Sample usage")}">${[
        ["daily", t("日常问答", "Everyday use")],
        ["coding", t("编程开发", "Coding")],
        ["writing", t("长文写作", "Long-form writing")],
        ["custom", t("自定义", "Custom")],
      ]
        .map(
          ([id, label]) =>
            `<button type="button" data-action="quote-scenario" data-value="${id}" aria-pressed="${state.scenario === id}">${label}</button>`,
        )
        .join("")}</div></div></div>
      ${state.scenario === "custom" ? `<div class="pc-custom">${input("inputTokens", t("输入 Token 总量", "Total input tokens"), state.inputTokens ?? 1000000, 1e12)}${input("outputTokens", t("输出 Token 总量", "Total output tokens"), state.outputTokens ?? 200000, 1e12)}${input("cacheHit", t("输入缓存命中率（%）", "Input cache hit rate (%)"), state.cacheHit ?? 0, 100)}${all.some((r) => r.tiers?.length) ? input("contextTokens", t("单次输入上下文 Token", "Input context tokens per request"), state.contextTokens ?? 10000, 1e12) : ""}${all.some((r) => r.unit === "次") ? input("calls", t("按次计费的调用次数", "Request count for per-call quotes"), state.calls ?? 100, 1e12) : ""}</div>` : ""}
      <div class="pc-usage-caption">${icon("calculator")}<span>${usage.valid ? `${t("这份用量：", "This workload: ")}${tokens(usage.inputTokens)} ${t("输入", "input")} + ${tokens(usage.outputTokens)} ${t("输出", "output")} · ${t("缓存命中", "cache hit")} ${number(usage.cacheHit)}%${all.some((r) => r.tiers?.length) ? ` · ${t("单次上下文", "context per request")} ${tokens(usage.contextTokens)}` : ""}` : t("请输入有效的用量，缓存命中率为 0–100%。", "Enter valid usage and a cache hit rate from 0 to 100%.")}</span><small>${t("示例用量，可切换自定义", "Example workload; customize as needed")}</small></div>
      <div class="pc-filter"><label>${icon("search")}<input name="q" aria-label="${t("搜索服务商或分组", "Search providers or groups")}" value="${esc(state.query)}" placeholder="${t("搜索中转站", "Search providers")}"></label><label><span>${t("排序", "Sort")}</span><select name="order" aria-label="${t("报价排列方式", "Quote order")}">${[
        ["total", t("参考费用最低", "Lowest estimated cost")],
        ["input", t("输入单价最低", "Lowest input price")],
        ["output", t("输出单价最低", "Lowest output price")],
      ]
        .map(
          ([id, label]) =>
            `<option value="${id}"${state.sort === id ? " selected" : ""}>${label}</option>`,
        )
        .join(
          "",
        )}</select></label>${groups.length ? `<button type="button" class="pc-budget-toggle" data-action="quote-budget" aria-expanded="${!!state.budgetOpen}">${state.budgetOpen ? t("收起预算估算", "Hide budget estimates") : t("按预算估算", "Estimate by budget")}</button>` : ""}</div>${state.budgetOpen ? `<div class="pc-budget-tools">${input("budget", t("我的预算", "My budget"), state.budget, 1e12)}<label><span>${t("预算币种", "Budget currency")}</span><select name="budgetCurrency" aria-label="${t("预算币种", "Budget currency")}"><option value="CNY"${state.budgetCurrency === "CNY" ? " selected" : ""}>${t("人民币（元）", "CNY")}</option><option value="USD"${state.budgetCurrency === "USD" ? " selected" : ""}>${t("美元", "USD")}</option></select></label><p>${t("保留当前输入、输出与缓存比例，估算同一预算可用的 Token；结果显示在对应币种的费用下方。", "Keep the current input/output and cache proportions to estimate tokens purchasable with your budget. Results appear under costs in the matching currency.")}</p></div>` : ""}</form>
      <div id="price-result" aria-live="polite"></div></section>`);
  }
  function rowDetails(row) {
    const key = row.bucket + ":" + row.stationId;
    return `<details class="pc-group-details"><summary>${t("查看分组与计费依据", "Groups & billing evidence")} <span>${row.options.length}</span>${icon("chevron")}</summary><div class="pc-group-content"><p>${t("默认展示符合当前用量的最低价分组；不同分组可能有账户资格要求，可选择自己的分组。", "The lowest-cost group is shown by default. Eligibility may differ; choose the group available to your account.")}</p><div class="pc-group-scroll"><table><thead><tr><th>${t("分组", "Group")}</th><th>${t("站方型号", "Provider model ID")}</th><th>${t("输入单价", "Input")}</th><th>${t("输出单价", "Output")}</th><th>${t("缓存读取", "Cache read")}</th><th>${t("参考费用", "Estimated cost")}</th><th></th></tr></thead><tbody>${row.options.map((q) => `<tr${q.id === row.id ? ' class="is-selected"' : ""}><td>${esc(q.group)}</td><td><code>${esc(q.sourceModel)}</code></td><td>${money(q.unit === "次" ? q.pricePerCall : q.input, q.currency)}</td><td>${money(q.output, q.currency)}</td><td>${money(q.cache, q.currency)}</td><td>${totalMoney(q.total, q.currency)}</td><td><button type="button" data-action="quote-group" data-key="${esc(key)}" data-value="${esc(q.id)}" aria-pressed="${q.id === row.id}">${q.id === row.id ? t("当前分组", "Selected") : t("选用此分组", "Use this group")}</button></td></tr>`).join("")}</tbody></table></div>${row.billingScope ? `<p class="pc-billing-scope">${esc(row.billingScope)}</p>` : ""}<div class="pc-source"><span>${t("更新时间（北京时间）", "Updated (UTC+8)")} ${esc(sourceDate(row.updatedAt))}</span>${safeUrl(row.sourceUrl) ? `<a href="${esc(safeUrl(row.sourceUrl))}" target="_blank" rel="noopener noreferrer nofollow">${t("查看站方报价", "Source pricing")} ↗</a>` : ""}</div><p>${t("单价已经包含分组倍率，缓存按输入用量的一部分计算，不再重复乘倍率。充值优惠、缓存写入及特殊计费条件以站方说明为准。", "Prices include group multipliers. Cached input is part of total input, not an extra charge. Recharge discounts, cache writes and special conditions follow provider rules.")}</p></div></details>`;
  }
  function budgetLine(row) {
    if (!state.budgetOpen || state.budgetCurrency !== row.currency) return "";
    const capacity = budgetCapacity(row, usage, state.budget);
    return capacity
      ? `<span class="pc-budget-result">${totalMoney(Number(state.budget), row.currency)} ${t("约可用", "buys about")} ${row.unit === "次" ? number(capacity.calls) + t("次", " requests") : tokens(capacity.totalTokens)}</span>`
      : "";
  }
  function comparableSection(group) {
    const [currency, billing] = group.bucket.split(":");
    const call = billing === "call";
    const pagination = paginateItems(group.rows, state.page, 20);
    const best =
      group.minimum == null
        ? null
        : group.rows.find((r) => r.total === group.minimum);
    const unit = call
      ? t("每次调用", "per request")
      : t("每 100 万 Token", "per 1M tokens");
    return `<section class="pc-currency" data-price-bucket="${group.bucket}"><header><div><h2>${currencyName(currency)}${call ? ` · ${t("按次计费", "per request")}` : ""}</h2><span>${group.rows.length} ${t("家可比较", "comparable providers")} · ${unit}${call ? ` · ${t("参考", "sample")} ${number(usage.calls)} ${t("次调用", "requests")}` : ""}</span></div>${best ? `<div class="pc-best"><span>${group.rows.length > 1 ? t("当前用量最低参考费用", "Lowest cost for this workload") : t("当前参考费用", "Estimated cost")}</span><strong>${totalMoney(group.minimum, currency)}</strong><small>${esc(best.stationName)}</small></div>` : ""}</header>
      <div class="pc-grid pc-table-head" aria-hidden="true"><span>${t("中转站", "Provider")}</span><span>${call ? t("每次价格", "Per request") : t("输入价格", "Input price")}</span><span>${t("输出价格", "Output price")}</span><span>${t("缓存读取", "Cache read")}</span><span>${t("这份用量的费用", "Cost for this workload")}</span></div>
      <div class="pc-provider-list">${pagination.rows.map((r) => `<article class="pc-provider${r.total != null && r.total === group.minimum && group.rows.length > 1 ? " is-lowest" : ""}" data-provider-id="${r.stationId}" data-quote-id="${esc(r.id)}"><div class="pc-grid"><div class="pc-provider-title"><a href="#/site/${r.stationId}">${logo(r.site)}<span><strong>${esc(r.stationName)}</strong><small>${esc(r.group)}</small>${r.modelMatch === "alias" ? `<small class="pc-model-id">${t("站方型号：", "Provider ID: ")}${esc(r.sourceModel)}</small>` : ""}${r.contextTier ? `<small class="pc-tier-note">${r.contextTier.max == null ? t("单次输入 ≥ ", "Input context ≥ ") + number(r.contextTier.min) + " Token" : t("单次输入 ≤ ", "Input context ≤ ") + number(r.contextTier.max) + " Token"}</small>` : ""}</span></a></div><div data-label="${call ? t("每次价格", "Per request") : t("输入价格", "Input price")}"><strong>${money(call ? r.pricePerCall : r.input, currency)}</strong></div><div data-label="${t("输出价格", "Output price")}"><strong>${call ? "—" : money(r.output, currency)}</strong></div><div data-label="${t("缓存读取", "Cache read")}"><strong>${r.cache == null ? t("未公开", "Not published") : money(r.cache, currency)}</strong></div><div class="pc-total" data-label="${t("这份用量的费用", "Cost for this workload")}"><strong>${r.total == null ? "—" : totalMoney(r.total, currency)}</strong><small>${r.total == null ? (!usage.valid ? t("请完善用量", "Complete usage inputs") : t("缺少缓存单价", "Cache price unavailable")) : r.selected ? t("按所选分组计算", "Selected group") : r.total === group.minimum && group.rows.length > 1 ? t("参考最低", "Lowest estimate") : t("按相同用量计算", "Same workload")}</small>${budgetLine(r)}</div></div>${rowDetails(r)}</article>`).join("")}</div>
      ${pagination.pages > 1 ? `<nav class="relay-quote-pagination"><span>${pagination.page} / ${pagination.pages}</span><button type="button" data-action="quote-page" data-value="${pagination.page - 1}"${pagination.page <= 1 ? " disabled" : ""}>${t("上一页", "Previous")}</button><button type="button" data-action="quote-page" data-value="${pagination.page + 1}"${pagination.page >= pagination.pages ? " disabled" : ""}>${t("下一页", "Next")}</button></nav>` : ""}</section>`;
  }
  function unknownSection() {
    if (!unknown.length) return "";
    return `<details class="pc-unverified"><summary>${icon("info")}<span>${t("暂无可比单价", "Providers without comparable prices")}: ${fullyUnknownSites.size} · ${t("待核验分组", "Unverified groups")}: ${unknown.length}</span><small>${t("查看原始报价", "View source records")} ↓</small></summary><p>${t("这些记录只有倍率、动态规则或缺少明确单位，暂不参与费用排名。", "These sources provide ratios, dynamic rules or unconfirmed units, so they are excluded from cost ranking.")}</p>${unknownSites
      .map((id) => {
        const values = unknown.filter((r) => r.stationId === id),
          first = values[0];
        return `<details class="pc-raw-provider"><summary>${esc(first.stationName)} <span>${values.length} ${t("个分组", "groups")}</span></summary><div class="pc-group-scroll"><table><thead><tr><th>${t("分组", "Group")}</th><th>${t("来源报价原文", "Original source pricing")}</th><th>${t("缓存", "Cache")}</th></tr></thead><tbody>${values.map((r) => `<tr><td>${esc(r.group)}</td><td>${esc(r.price)}</td><td>${esc(r.cacheText)}</td></tr>`).join("")}</tbody></table></div></details>`;
      })
      .join("")}</details>`;
  }
  function snapshotResults() {
    if (state.loading) return `<div class="relay-empty" role="status">${t("正在加载这个型号的报价…", "Loading prices for this model…")}</div>`;
    if (state.error) return `<div class="relay-empty" role="alert"><p>${esc(state.error)}</p><button type="button" data-action="quote-model" data-value="${esc(state.model)}">${t("重新加载", "Retry")}</button></div>`;
    const alternatives = models
      .filter((m) => m.verifiedCount >= 2 && m.id !== state.model)
      .slice(0, 3);
    return `${unavailableSelection ? `<p class="pc-comparison-caption" role="status">${esc(unavailableSelection)} · ${t("尚未确认对应的标准模型，请选择标准型号后再比较。", "No standard model mapping is confirmed. Select a standard model to compare.")}</p>` : ""}<div class="pc-result-heading"><div><span class="pc-step">3</span><h2>${esc(state.model || t("选择模型后查看报价", "Choose a model to see prices"))}</h2></div><span>${new Set(all.map((r) => r.stationId)).size} ${t("家支持", "providers list this model")} · ${available} ${t("家已有可比报价", "with comparable quotes")}</span></div>
      ${groups.length ? `<p class="pc-comparison-caption">${t("按同一标准型号比较，每家先展示一个分组；人民币与美元分别计算。", "Compare the same standard model, one group per provider; CNY and USD are calculated separately.")}</p>${groups.map(comparableSection).join("")}` : `<div class="relay-empty"><h2>${search ? t("没有匹配的中转站", "No matching providers") : t("这个型号暂时还缺少可直接比较的报价", "Comparable prices are not yet available for this model")}</h2><p>${search ? t("清空搜索词可查看其他站点。", "Clear the search to see other providers.") : t("只公开倍率或动态规则的记录不会当成完整单价；你可以先查看下面的来源资料，或换一个模型。", "Ratios and dynamic rules are not fixed unit prices. View the source records below or choose another model.")}</p>${!search && alternatives.length ? `<div class="pc-alternatives">${alternatives.map((m) => `<button type="button" data-action="quote-model" data-value="${esc(m.id)}">${esc(m.id)} · ${m.verifiedCount} ${t("家可比", "comparable")}</button>`).join("")}</div>` : ""}</div>`}
      ${unknownSection()}${unmappedCount ? `<p class="pc-comparison-caption">${t("未确认归属的站方别名暂不参与比较，原始报价仍可在对应站点查看。", "Unmapped provider aliases are excluded; source prices remain available on station pages.")}</p>` : ""}<p class="pc-footnote">${icon("shield")} ${t("型号对应关系仅用于报价归类，不代表模型真伪鉴定。参考费用按站内计费额度与所选用量计算，不等于实际充值支出；账户分组、充值优惠、缓存写入和长上下文规则可能影响实际账单。", "Model mappings classify quotes and do not authenticate model identity. Estimates use provider billing credits and the chosen workload, not actual recharge spending; group eligibility, discounts, cache writes and context rules can change the bill.")}</p>`;
  }
  return { snapshotPrices, snapshotResults };
}
