import { renderModelField } from "../model-catalog.mjs";
import { channelTrend } from "./model-channel-ui.mjs";
import { sourceDate, sourceLink } from "./station-source-ui.mjs";

const numeric = (value) => typeof value === "number" && Number.isFinite(value);
const display = (value, suffix = "") =>
  numeric(value) ? `${Number(value.toFixed(3))}${suffix}` : "—";
const states = {
  pass: "通过",
  warn: "留意",
  fail: "未通过",
  unsupported: "不支持",
  error: "未测成",
  pending: "未执行",
};

export function stationComparison(c, selected, state, helpers) {
  const { action, removeButton, ui } = helpers;
  const esc = c.esc;
  const data = state?.data;
  if (!data)
    return `<div class="cmp-message" role="status">${c.icon("activity")}<span>${state?.error ? "对比数据加载失败，请重试。" : "正在读取检测、报价与渠道记录…"}</span>${state?.error ? action(c, "重新加载", "compare-reload", "", "wk-button") : ""}</div>`;
  const records = selected.map((s) => ({
    ...s,
    evidence: data.items.find((i) => i.id === s.id) || {},
  }));
  const model = data.model;
  const groups = ui.compareGroups || {};
  const report = (s, kind) => s.evidence.reports?.[kind];
  const relay = (s) => report(s, "中转站检测");
  const timing = (s) =>
    report(s, "延迟与成功率") || relay(s) || report(s, "基础可用性");
  const streaming = (s) => report(s, "流式性能") || relay(s);
  const quote = (s) =>
    s.evidence.quotes?.find((q) => q.group === groups[s.id]) ||
    s.evidence.quotes?.[0];
  const note = (text) => `<small class="wk-cell-note">${esc(text)}</small>`;
  const absent = (text) => `<span class="cmp-muted">${text}</span>`;
  const reportLink = (r) =>
    r ? `<a class="cmp-report-link" href="${esc(r.href)}">查看报告 ↗</a>` : "";
  const reportMeta = (r) =>
    r
      ? `<small class="cmp-report-meta">${esc(sourceDate(r.date))}${r.complete === false ? " · 未完整完成" : ""}</small>${reportLink(r)}`
      : "";
  const resultKey = (r, value) =>
    JSON.stringify([value, r?.protocol, r?.version, r?.group, r?.complete]);
  const metric = (label, getReport, name, unit) => ({
    label,
    key: (s) => resultKey(getReport(s), getReport(s)?.metrics?.[name]),
    view: (s) => {
      const r = getReport(s),
        v = r?.metrics?.[name];
      return numeric(v)
        ? `<strong>${display(v)}<small> ${unit}</small></strong>${name === "successRate" ? note(`${r.metrics.successCount ?? "—"} / ${r.metrics.requestCount ?? r.metrics.total ?? "—"} 请求`) : ""}${reportMeta(r)}`
        : absent(r ? "报告未测得" : "暂无公开实测");
    },
  });
  const money = (s, name) => {
    const p = quote(s)?.pricing;
    if (
      !p?.unitVerified ||
      !["USD", "CNY"].includes(p.currency) ||
      !["百万 Token", "次"].includes(p.unit) ||
      !numeric(p[name])
    )
      return absent("未核实金额");
    return `<strong>${p.currency === "USD" ? "$" : "¥"}${display(p[name])}</strong>${note(p.unit === "次" ? "/ 次" : "/ 百万 Token")}`;
  };
  const moneyRow = (label, name) => ({
    label,
    key: (s) =>
      JSON.stringify([
        quote(s)?.pricing?.[name],
        quote(s)?.pricing?.currency,
        quote(s)?.pricing?.unit,
        quote(s)?.pricing?.unitVerified,
      ]),
    view: (s) => money(s, name),
  });
  let evidenceRows = [
    {
      label: "中转站检测",
      key: (s) => resultKey(relay(s), relay(s)?.score),
      view: (s) => {
        const r = relay(s);
        return r
          ? `${numeric(r.score) ? `<strong class="cmp-score">${r.score}<small> / 100</small></strong>` : absent("证据不足")}${note(r.verdict || "本轮检测")}${reportMeta(r)}`
          : `${absent("暂无公开实测")}${note("检测后经审核可纳入对比")}`;
      },
    },
    {
      label: "糖果测试",
      key: (s) => {
        const r = report(s, "糖果测试");
        return resultKey(r, [r?.metrics.correct, r?.metrics.total]);
      },
      view: (s) => {
        const r = report(s, "糖果测试");
        return r
          ? `<strong class="cmp-score">${display(r.metrics.correct)}<small> / ${display(r.metrics.total)}</small></strong>${note("答对 / 本轮题数")}${note(r.version || "题库版本未记录")}${reportMeta(r)}`
          : absent("暂无公开实测");
      },
    },
    {
      label: "模型指纹",
      help: "候选相似度不等于模型身份认证。",
      key: (s) => {
        const r = report(s, "模型指纹");
        return resultKey(r, r?.fingerprint);
      },
      view: (s) => {
        const r = report(s, "模型指纹"),
          f = r?.fingerprint;
        return r
          ? `${f?.predictionName || f?.prediction ? `<strong>${esc(f.predictionName || f.prediction)}</strong>${note("候选相对权重")}<span class="cmp-probability">${display(numeric(f.probability) ? f.probability * 100 : null, "%")}</span>` : absent("样本不足，无法判定")}${note(f?.bank?.version || "指纹库版本未记录")}${reportMeta(r)}`
          : absent("暂无公开实测");
      },
    },
    metric("请求成功率", timing, "successRate", "%"),
    metric("首字响应 TTFT", streaming, "ttftMs", "ms"),
    metric("流式输出速度", streaming, "tokensPerSecond", "tokens/s"),
    metric("平均响应耗时", timing, "averageLatencyMs", "ms"),
    {
      label: "检测条件",
      key: (s) =>
        JSON.stringify(
          Object.values(s.evidence.reports || {}).map((r) => [
            r.type,
            r.protocol,
            r.version,
            r.group,
          ]),
        ),
      view: (s) => {
        const rs = Object.values(s.evidence.reports || {});
        return rs.length
          ? rs
              .map(
                (r) =>
                  `<div class="cmp-condition"><b>${esc(r.type)}</b><span>${esc(r.protocol || "协议未记录")}</span><small>${esc((r.version || "版本未记录").replace(/^veridrop-basic-/, "relay-"))}</small><small>${esc(r.group || "检测分组未记录")}</small></div>`,
              )
              .join("")
          : absent("尚无该型号的审核公开报告");
      },
    },
  ];
  if (!records.some((s) => Object.keys(s.evidence.reports || {}).length)) {
    evidenceRows = evidenceRows.slice(0, 3).concat({
      label: "性能指标",
      key: () => null,
      view: () => absent("检测后展示成功率、首字响应、输出速度与耗时"),
    });
  }
  let priceRows = [
    {
      label: "报价分组",
      key: (s) => quote(s)?.group || "",
      view: (s) =>
        s.evidence.quotes?.length
          ? `<select class="cmp-group" data-compare-group="${esc(s.id)}" aria-label="${esc(s.name)} 报价分组">${s.evidence.quotes.map((q) => `<option value="${esc(q.group)}" ${q === quote(s) ? "selected" : ""}>${esc(q.group || "公开分组")}</option>`).join("")}</select>`
          : absent("未列出该型号报价"),
    },
    moneyRow("输入价格", "input"),
    moneyRow("输出价格", "output"),
    moneyRow("缓存读取价格", "cache"),
    moneyRow("按次价格", "pricePerCall"),
    {
      label: "来源报价与计费",
      help: "倍率不能直接当作金额；币种、单位或计费规则不同时不排名。",
      key: (s) => JSON.stringify(quote(s)?.cells?.slice(2)),
      view: (s) => {
        const q = quote(s);
        return q
          ? `<span>${esc(q.cells?.[3] || "—")}</span>${note(q.cells?.[2] || "未提供倍率")}${q.pricing?.billingExpression ? note("包含阶梯或动态计费规则") : ""}${q.pricing?.unitVerified ? "" : note("币种或单位待核实")}`
          : absent("暂无来源报价");
      },
    },
    {
      label: "报价更新时间",
      key: (s) => quote(s)?.updatedAt || s.evidence.pricingUpdatedAt,
      view: (s) =>
        `${note(sourceDate(quote(s)?.updatedAt || s.evidence.pricingUpdatedAt))}${quote(s)?.updatedAt ? "" : sourceLink(s.evidence.pricingSourceUrl, esc)}`,
    },
  ];
  if (!records.some((s) => quote(s)?.pricing?.unitVerified)) {
    priceRows = [
      priceRows[0],
      {
        label: "标准化金额",
        key: () => null,
        view: () => absent("币种或单位待核实"),
      },
      ...priceRows.slice(5),
    ];
  } else if (!records.some((s) => numeric(quote(s)?.pricing?.pricePerCall))) {
    priceRows = priceRows.filter((row) => row.label !== "按次价格");
  }
  const channelRows = [
    {
      label: "该型号渠道记录",
      key: (s) =>
        JSON.stringify(
          s.evidence.channels?.map((ch) => [
            ch.name,
            ch.status,
            ch.history,
            ch.windows,
          ]),
        ),
      view: (s) =>
        s.evidence.channels?.length
          ? s.evidence.channels
              .map(
                (ch) =>
                  `<div class="cmp-channel"><div><b>${esc(ch.name || ch.group)}</b><span class="cmp-state ${ch.status === "正常" ? "is-good" : ch.status === "未核验" ? "" : "is-warn"}">${esc(ch.status)}</span></div>${channelTrend(ch, s.evidence.channelSnapshot, "24h", esc)}</div>`,
              )
              .join("")
          : absent("未提供该型号的监测映射"),
    },
    {
      label: "全站渠道概况",
      help: "全站概况不代表所选模型或报价分组的状态。",
      key: (s) => JSON.stringify(s.evidence.channelStates),
      view: (s) =>
        s.evidence.channelCount
          ? `<div class="cmp-channel-counts">${Object.entries(
              s.evidence.channelStates,
            )
              .map(([k, v]) => `<span>${esc(k)} <b>${v}</b></span>`)
              .join("")}</div>`
          : absent("来源未提供渠道记录"),
    },
    {
      label: "渠道更新时间",
      key: (s) => s.evidence.channelSnapshot?.collectedAt,
      view: (s) => {
        const snap = s.evidence.channelSnapshot;
        return snap
          ? `${note(sourceDate(snap.collectedAt))}${snap.stale ? '<span class="cmp-state is-warn">采集已过期</span>' : ""}${sourceLink(snap.sourceUrl, esc)}`
          : "—";
      },
    },
  ];
  const policies = [
    {
      label: "最低充值",
      key: (s) => s.minRecharge,
      view: (s) => esc(s.minRecharge),
    },
    {
      label: "支付方式",
      key: (s) => JSON.stringify(s.payments),
      view: (s) =>
        `<div class="wk-compare-payments">${s.payments.map((p) => `<span><img src="${esc(p.icon)}" alt="" width="17" height="17">${esc(p.name)}</span>`).join("") || "未公开"}</div>`,
    },
    { label: "发票", key: (s) => s.invoice, view: (s) => esc(s.invoice) },
    { label: "退款政策", key: (s) => s.refund, view: (s) => esc(s.refund) },
  ];
  const tbody = (title, rows) =>
    `<tbody><tr class="wk-matrix-group"><th colspan="${records.length + 1}">${title}</th></tr>${rows
      .map((row) => {
        const equal =
          records.length > 1 &&
          records.every((s) => Object.is(row.key(s), row.key(records[0])));
        return `<tr data-equal="${equal}" ${equal && ui.differences ? "hidden" : ""}><th scope="row">${row.label}${row.help ? `<small>${row.help}</small>` : ""}</th>${records.map((s) => `<td>${row.view(s)}</td>`).join("")}</tr>`;
      })
      .join("")}</tbody>`;
  const header = `<thead><tr><th scope="col">比较维度<small>同型号 · 逐项看证据</small></th>${records.map((s) => `<th scope="col"><div class="wk-matrix-identity">${c.logo(s)}${removeButton(c, s)}</div><a href="#/site/${s.id}">${esc(s.name)}</a><small>${esc(s.domain)}</small><span class="cmp-coverage">${s.evidence.modelListed ? "已列出该型号" : "公开资料未列出该型号"}</span><div class="cmp-header-actions"><a href="#/site/${s.id}">站点详情</a><a class="cmp-test-link" href="/tools/api-check/?${esc(new URLSearchParams({ site: s.id, model, endpoint: s.apiBaseUrl }).toString())}">去检测 ↗</a></div></th>`).join("")}</tr></thead>`;
  const table = (head, body) =>
    `<div class="wk-matrix-scroll" tabindex="0" role="region" aria-label="站点实测与报价对比，可横向滚动"><table class="wk-matrix cmp-matrix" style="--wk-columns:${records.length}">${head}${body}</table></div>`;
  const checks = new Map();
  records.forEach((s) =>
    relay(s)?.checks?.forEach((ch) =>
      checks.set(ch.id, ch.label || ch.title || ch.id),
    ),
  );
  const checkRows = [...checks].map(([id, label]) => ({
    label,
    key: (s) => relay(s)?.checks.find((ch) => ch.id === id)?.status,
    view: (s) => {
      const status = relay(s)?.checks.find((ch) => ch.id === id)?.status;
      return status
        ? `<span class="cmp-check ${esc(status)}">${esc(states[status] || status)}</span>`
        : absent("暂无实测");
    },
  }));
  return `<div class="cmp-controls"><label for="wk-compare-model">对比同一模型</label>${renderModelField(data.models, { id: "wk-compare-model", value: model, label: "对比模型" })}<span>${records.filter((s) => s.evidence.modelListed).length} / ${records.length} <span>家列出该型号</span></span>${action(c, c.icon("refresh") + " 刷新数据", "compare-reload", "", "wk-button wk-quiet")}</div>
    <p class="cmp-context">实测取该型号各类检测的最新审核公开报告。检测时间、协议与分组可能不同，请结合条件判断；报价分组切换不改变检测记录。</p>${records.length > 1 && !data.models.some((m) => m.providers === records.length) ? '<p class="cmp-context cmp-unmatched">所选服务商暂无共同公开的精确型号，当前按所选型号展示各站已有资料。</p>' : ""}
    <div class="wk-comparison-toolbar"><label><input id="wk-differences" type="checkbox" ${ui.differences ? "checked" : ""} ${records.length < 2 ? "disabled" : ""}> 只看不同项</label><span>检测 · 性能 · 报价 · 渠道</span></div><p class="wk-mobile-hint">← 左右滑动查看其他服务商 →</p>
    ${table(header, tbody("实测与性能", evidenceRows) + tbody("该型号报价", priceRows) + tbody("渠道状态与来源", channelRows))}
    ${checkRows.length ? `<details class="cmp-more"><summary>展开逐项检测差异 <span>${checkRows.length} 项</span></summary>${table("", tbody("功能检测逐项对照", checkRows))}</details>` : ""}
    <details class="cmp-more"><summary>充值与服务政策 <span>查看其他差异</span></summary>${table("", tbody("服务与保障", policies))}</details>`;
}
