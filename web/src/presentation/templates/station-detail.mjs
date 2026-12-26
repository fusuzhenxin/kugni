import { stationVisitHref } from "../station-visit.mjs";
import { stationMonitorView } from "./station-monitor-ui.mjs";
import { sourceOverview } from "./source-performance-ui.mjs";
import { channelTrend } from "./model-channel-ui.mjs";
import {
  sourceDate,
  sourceLink,
  stationNotices,
} from "./station-source-ui.mjs";

const stateLabels = {
  match: "候选一致",
  different: "候选不同",
  uncertain: "待判断",
  uncalibrated: "未校准",
  insufficient: "样本不足",
  failed: "请求失败",
};

const detailGlyphs = {
  down: '<path d="m6 9 6 6 6-6"/>',
  code: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  layers:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M16 4v16"/>',
};

function latencyChart(evidence, esc) {
  const rows = (evidence.latencyHistory || []).slice(-100);
  if (!rows.length)
    return '<div class="sd-chart-empty">暂无公开首字响应采样，检测完成并审核公开后展示趋势。</div>';
  const first = Date.parse(
    rows[0].at + (/(Z|[+-]\d\d:\d\d)$/.test(rows[0].at) ? "" : "Z"),
  );
  const last = Date.parse(
    rows.at(-1).at + (/(Z|[+-]\d\d:\d\d)$/.test(rows.at(-1).at) ? "" : "Z"),
  );
  const max = Math.max(1, ...rows.map((r) => r.ms)) * 1.12;
  const points = rows.map((r) => {
    const at = Date.parse(r.at + (/(Z|[+-]\d\d:\d\d)$/.test(r.at) ? "" : "Z"));
    return {
      ...r,
      x:
        rows.length === 1
          ? 450
          : 48 + ((at - first) / Math.max(1, last - first)) * 802,
      y: 145 - (r.ms / max) * 113,
    };
  });
  return `<svg class="sd-latency-chart" viewBox="0 0 890 177" role="img" aria-label="近60天公开检测首字响应采样趋势">${[0, 0.5, 1].map((n) => `<line x1="48" x2="850" y1="${145 - n * 113}" y2="${145 - n * 113}"/><text x="37" y="${149 - n * 113}" text-anchor="end">${Math.round(n * max)}</text>`).join("")}<polyline points="${points.map((r) => `${r.x},${r.y}`).join(" ")}"/>${points.map((r) => `<a href="${esc(r.href)}"><circle cx="${r.x}" cy="${r.y}" r="3.5"><title>${esc(r.model)} · ${esc(sourceDate(r.at))} · ${Math.round(r.ms)} ms</title></circle></a>`).join("")}<text x="48" y="170">${esc(sourceDate(rows[0].at).slice(5))}</text><text x="850" y="170" text-anchor="end">${esc(sourceDate(rows.at(-1).at).slice(5))}</text></svg><div class="sd-chart-times"><span>${esc(sourceDate(rows[0].at).slice(5))}</span><span>0–${Math.round(max)} ms</span><span>${esc(sourceDate(rows.at(-1).at).slice(5))}</span></div>`;
}

function monitor(s, ui) {
  const { esc, icon, brandIcon, modelView } = ui;
  const snapshot = s.channelSnapshot;
  const {
    mode,
    items: channels,
    selected,
    filtered,
    visible,
    canSwitch,
  } = stationMonitorView(snapshot, modelView);
  const noun = mode === "model" ? "模型" : "分组";
  const range = modelView.range;
  const ranges = snapshot?.supportedRanges || ["24h", "7d", "30d"];
  return `<section class="panel sd-monitor" data-detail-section="monitor-heading" aria-labelledby="monitor-heading"><header class="sd-panel-head"><div><h2 id="monitor-heading" tabindex="-1">${icon("activity")}运行状态与趋势</h2><p>渠道状态看可用性，公开检测看实际表现</p></div><div class="sd-monitor-controls">${
    canSwitch
      ? `<div class="sd-range-switch" aria-label="状态展示方式">${[
          ["group", "按分组"],
          ["model", "按模型"],
        ]
          .map(
            ([value, label]) =>
              `<button type="button" data-action="detail-monitor-mode" data-value="${value}" aria-pressed="${mode === value}" class="${mode === value ? "active" : ""}">${label}</button>`,
          )
          .join("")}</div>`
      : ""
  }<label class="sd-channel-select"><span class="sr-only">筛选监控${noun}</span><select data-detail-channel aria-label="筛选监控${noun}"><option value="">全部${noun}</option>${channels.map((c) => `<option value="${esc(c.id || c.name)}" ${(c.id || c.name) === selected ? "selected" : ""}>${esc(c.monitorLabel)}</option>`).join("")}</select>${icon("down")}</label><div class="sd-range-switch" aria-label="状态历史范围">${ranges.map((r) => `<button type="button" data-action="detail-model-range" data-value="${esc(r)}" aria-pressed="${r === range}" class="${r === range ? "active" : ""}">${{ "90m": "90分钟", "24h": "24小时", "7d": "7天", "30d": "30天" }[r] || esc(r)}</button>`).join("")}</div></div></header><div class="sd-monitor-overview">${sourceOverview(s, esc)}${snapshot?.stale ? '<span class="sd-stale">来源已过期 · 待更新</span>' : ""}</div><div class="sd-chart-head"><b><i></i>首字响应 TTFT</b><span>近 60 天公开实测 · ms · 点击采样点查看报告</span></div>${latencyChart(s.testEvidence || {}, esc)}<div class="sd-channel-head"><b>${noun}状态</b><span>${snapshot?.historyKind === "configuration" ? "站方开放配置 · 非调用实测，无历史趋势" : snapshot?.historyKind === "ordered-calls" ? "近期调用 · 较早 → 最近（非时间轴）" : "来源监控历史 · 未采样处保留空白"}</span></div><div class="sd-channel-list">${visible.length ? visible.map((c) => `<div class="sd-channel-row"><span class="sd-channel-label">${brandIcon(c.modelIds?.[0] || c.platform || c.name)}<span title="${esc(c.monitorLabel)}">${esc(c.monitorLabel)}</span></span>${channelTrend(c, snapshot, range, esc)}</div>`).join("") : '<p class="sd-empty">来源未返回对应状态数据，暂不展示可用性结论。</p>'}</div>${filtered.length > 5 ? `<button type="button" class="sd-more" data-action="detail-monitor-expand">${modelView.monitorExpanded ? `收起${noun}` : `查看全部 ${filtered.length} 个${noun}`}${icon("down")}</button>` : ""}<footer class="sd-source-meta"><span>${snapshot ? `采集更新于 ${esc(sourceDate(snapshot.collectedAt))}（北京时间）` : "尚未接入渠道监控"}</span>${sourceLink(snapshot?.sourceUrl, esc)}${snapshot?.historyKind === "configuration" ? "" : '<span class="sd-legend"><i class="good"></i>正常<i class="warn"></i>波动<i class="bad"></i>异常<i class="unknown"></i>无记录</span>'}</footer></section>`;
}

function tests(s, ui) {
  const { esc, icon, brandIcon } = ui,
    evidence = s.testEvidence || {};
  const filters = [
    ["all", "全部测试"],
    ["interface", "接口检测"],
    ["fingerprint", "模型指纹"],
    ["candy", "糖果测试"],
    ["pelican", "鹈鹕测试"],
  ];
  const reportLink = (r) =>
    `<a href="${esc(r.href)}" class="sd-report-link">查看报告 ${icon("arrow")}</a>`;
  const empty =
    '<p class="sd-empty">近60天暂无审核公开的测试记录。完成检测并公开后将在这里展示。</p>';
  return `<section class="panel sd-tests" data-detail-section="tests-heading" aria-labelledby="tests-heading"><header class="sd-panel-head"><div><h2 id="tests-heading" tabindex="-1">${icon("bolt")}检测与模型表现</h2><p>按型号查看结果，点击进入对应的真实报告</p></div><a class="sd-report-link" href="#/check?site=${esc(s.id)}">发起检测 ${icon("arrow")}</a></header><nav class="sd-test-tabs" aria-label="测试类型">${filters.map(([key, label], i) => `<button type="button" data-action="detail-test-tab" data-value="${key}" aria-pressed="${i === 0}" class="${i === 0 ? "active" : ""}">${label}</button>`).join("")}</nav>
  <div class="sd-test-panel" data-detail-test-panel="interface"><div class="sd-subhead"><h3>按模型查看检测表现</h3><span>近30天 · 评分检测 · 点击型号查看最近报告</span></div><div class="sd-model-results"><div class="sd-result-table"><table><thead><tr><th>模型</th><th>次数</th><th>通过 / 未通过</th><th>中位分</th><th>最近检测</th></tr></thead><tbody>${(evidence.models || []).map((r) => `<tr data-detail-report tabindex="0" role="link" aria-label="查看 ${esc(r.model)} 最近检测报告"><td><a href="${esc(r.latest.href)}" class="sd-model-report">${brandIcon(r.model)}<span>${esc(r.model)}</span>${icon("arrow")}</a></td><td>${r.count}</td><td><div class="sd-pass-result"><span class="sd-pass-track"><i style="width:${(r.passed / r.count) * 100}%"></i><i class="failed" style="width:${(r.failed / r.count) * 100}%"></i></span><span>${r.passed} / ${r.failed}${r.unknown ? ` <small>· ${r.unknown} 未判定</small>` : ""}</span></div></td><td><span class="sd-score ${r.medianScore < 70 ? "low" : ""}">${r.medianScore}</span></td><td><time>${esc(sourceDate(r.latest.date).slice(0, 10))}</time></td></tr>`).join("")}</tbody></table>${!evidence.models?.length ? empty : ""}</div><aside class="sd-failures"><h3>最常未通过的检测项</h3><p>只统计真实失败项</p>${(evidence.failures || []).map((r) => `<div><span>${esc(r.label)}</span><b>${r.count}</b><i style="--failure-width:${(r.count / evidence.failures[0].count) * 100}%"></i></div>`).join("") || '<p class="sd-empty">暂无公开失败项统计</p>'}</aside></div><p class="sd-test-note">通过以报告结论为准；“未判定”包含未记录结论的测试，审核通过不代表测试通过。</p>${evidence.reports?.length ? `<details class="sd-report-history"><summary>最近检测记录<span>近60天 · 最多30条 ${icon("down")}</span></summary><div>${evidence.reports.map((r) => `<a href="${esc(r.href)}"><span>${brandIcon(r.model)}<b>${esc(r.model)}</b><small>${esc(r.type)}</small></span><span>${r.score == null ? "查看结果" : `${r.score} / 100`}<time>${esc(sourceDate(r.date))}</time>${icon("arrow")}</span></a>`).join("")}</div></details>` : ""}</div>
  <div class="sd-test-panel" data-detail-test-panel="fingerprint"><div class="sd-subhead"><h3>模型指纹测试</h3><span>候选匹配不等于身份认证</span></div><div class="sd-fingerprint-grid">${(evidence.fingerprint || []).map((r) => `<article class="sd-fingerprint-card"><div class="sd-card-model">${brandIcon(r.model)}<strong>${esc(r.model)}</strong></div><span class="sd-result-state">${stateLabels[r.state] || "待判断"}</span><p>库内候选：${esc(r.prediction || "暂无有效候选")}</p><footer><time>${esc(sourceDate(r.date))}</time>${reportLink(r)}</footer></article>`).join("") || empty}</div></div>
  <div class="sd-test-panel" data-detail-test-panel="candy"><div class="sd-subhead"><h3>糖果测试</h3><span>分数、正确题数与逐题结果</span></div><div class="sd-candy-grid">${(evidence.candy || []).map((r) => `<a class="sd-candy-card" href="${esc(r.href)}"><div class="sd-card-model">${brandIcon(r.model)}<b>${esc(r.model)}</b></div><strong>${r.score == null ? "—" : r.score}<small> / 100</small></strong><span>${r.correct == null ? "题数未记录" : `${r.correct} / ${r.total ?? "—"} 题正确`}</span><footer>${esc(sourceDate(r.date).slice(5))} · 查看逐题结果 ${icon("arrow")}</footer></a>`).join("") || empty}</div></div>
  <div class="sd-test-panel" data-detail-test-panel="pelican"><div class="sd-subhead"><h3>鹈鹕绘图测试</h3><span>查看画面与完整执行结果</span></div><div class="sd-pelican-grid">${(evidence.pelican || []).map((r) => `<article class="sd-pelican-card">${r.artworkUrl ? `<div class="sd-art"><iframe src="${esc(r.artworkUrl)}" sandbox="" loading="lazy" referrerpolicy="no-referrer" title="${esc(r.model)} 鹈鹕测试画面"></iframe><a href="${esc(r.href)}" aria-label="查看 ${esc(r.model)} 鹈鹕测试报告"></a></div>` : '<div class="sd-art sd-empty-art">未生成画面</div>'}<div class="sd-pelican-info"><span class="sd-card-model">${brandIcon(r.model)}<b>${esc(r.model)}</b></span><footer><time>${esc(sourceDate(r.date).slice(5))}</time>${reportLink(r)}</footer></div></article>`).join("") || empty}</div></div></section>`;
}

export function stationDetail(s, ui) {
  const baseIcon = ui.icon;
  ui = {
    ...ui,
    icon: (key) =>
      detailGlyphs[key]
        ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${detailGlyphs[key]}</svg>`
        : baseIcon(key),
  };
  const {
    esc,
    icon,
    logo,
    detailInfo,
    sourceModelTable,
    reviews,
    state,
    modelView,
  } = ui;
  const e = s.testEvidence || {},
    count = (v) => (v == null ? "—" : String(v));
  const nav = [
    ["monitor-heading", "activity", "运行与实测"],
    ["models-heading", "layers", "模型与价格"],
    ["tests-heading", "shield", "检测记录"],
    ["updates-heading", "news", "站点公告"],
    ["reviews-heading", "chat", "用户评价"],
  ];
  const heading = (id, glyph, text) =>
    `<h2 id="${id}" tabindex="-1">${icon(glyph)}${text}</h2>`;
  return `<div class="container page detail-page sd-page"><div class="breadcrumbs"><a href="#/">首页</a> / <a href="#/sites">中转站</a> / ${esc(s.name)}</div><header class="sd-hero"><div class="sd-identity">${logo(s)}<div><h1>${esc(s.name)}</h1><div class="sd-identity-meta"><span>${icon("globe")}${esc(s.domain)}</span><span>${esc(s.kind)}</span><span>${s.modelCount == null ? "模型待同步" : `${s.modelCount} 个模型`}</span></div><p>运行状态、实测记录与服务资料，在这里查看。</p></div></div><div class="sd-hero-actions"><button type="button" class="sd-layout-toggle" data-action="detail-layout" aria-pressed="false">${icon("layers")}<span>收起资料栏</span></button><button class="btn light" type="button" data-action="detail-copy-api" data-value="${esc(s.apiBaseUrl)}">${icon("code")}复制 API 地址</button><a class="btn light" data-station-id="${esc(s.id)}" href="${esc(stationVisitHref(s))}" target="_blank" rel="noopener noreferrer">访问官网 ${icon("arrow")}</a><a class="btn primary" href="#/check?site=${esc(s.id)}">${icon("bolt")}发起检测</a></div></header><nav class="detail-tabs" aria-label="详情页导航">${nav.map(([id, glyph, label], i) => `<button type="button" data-action="detail-section" data-value="${id}" ${i ? "" : 'class="active" aria-current="location"'}>${icon(glyph)}<span>${label}</span>${id === "models-heading" ? `<small>${s.modelCount ?? "—"}</small>` : id === "updates-heading" ? `<small>${s.publicUpdates?.length || 0}</small>` : ""}</button>`).join("")}</nav>
  <section class="panel sd-stats" aria-label="公开检测统计">${[
    [
      "近30天评分检测",
      count(e.total30),
      "次",
      e.latestAt
        ? "最近公开检测 " + sourceDate(e.latestAt).slice(0, 10)
        : "暂无公开检测",
    ],
    [
      "其中判定通过",
      count(e.passed30),
      "次",
      e.evaluated30
        ? `已判定 ${e.evaluated30} 次 · 通过率 ${((e.passed30 / e.evaluated30) * 100).toFixed(1)}%`
        : "暂无明确通过结论",
    ],
    ["近30天分数中位数", count(e.medianScore30), "/ 100", "只统计有效评分报告"],
    [
      "近60天公开检测",
      count(e.total60),
      "次",
      `其中 ${e.activeDays60 || 0} 天有检测记录`,
    ],
  ]
    .map(
      ([label, value, unit, note]) =>
        `<div><span>${label}</span><strong>${value}<small>${unit}</small></strong><p>${esc(note)}</p></div>`,
    )
    .join("")}</section>
  <div class="sd-compact-facts"><b>站点资料</b><span>${esc(s.kind)}</span><span>最低充值 ${esc(s.minRecharge)}</span><span>发票 ${esc(s.invoice)}</span><button type="button" class="sd-report-link" data-action="detail-layout">显示完整资料 ${icon("arrow")}</button></div>
  <div class="sd-layout"><div class="sd-main">${monitor(s, ui)}${tests(s, ui)}<details class="panel sd-fold" ${modelView.modelsOpen ? "open" : ""} data-detail-section="models-heading"><summary>${heading("models-heading", "layers", "模型与价格")}<span>${s.modelCount ?? "—"} 个模型 · 展开查看 ${icon("down")}</span></summary><div class="sd-fold-content"><div id="source-model-browser" data-site="${esc(s.id)}">${sourceModelTable(s)}</div></div></details><details class="panel sd-fold" data-detail-section="updates-heading"><summary>${heading("updates-heading", "news", "站点公告")}<span>${s.publicUpdates?.length || 0} 条公告 ${icon("down")}</span></summary><div class="sd-fold-content">${s.publicUpdates?.length ? stationNotices(s.publicUpdates, esc) : '<p class="sd-empty">暂未采集到站点公告。</p>'}</div></details>${reviews(s.id)}</div>
  <aside class="sd-sidebar"><section class="panel sd-info" data-detail-section="overview-heading"><header class="sd-panel-head">${heading("overview-heading", "building", "站点资料")}<a class="sd-report-link" data-station-id="${esc(s.id)}" href="${esc(stationVisitHref(s))}" target="_blank" rel="noopener noreferrer">官网 ${icon("arrow")}</a></header><div class="sd-info-body"><details class="sd-description"><summary>${esc(s.desc)}</summary><p>${esc(s.description || s.desc)}</p>${s.assessmentSummary ? `<p>${esc(s.assessmentSummary)}</p>` : ""}</details>${s.promo && !["—", "未公开"].includes(s.promo) ? `<p class="sd-benefit">${icon("gift")}${esc(s.promo)}</p>` : ""}${detailInfo(s)}<div class="sd-info-actions"><button type="button" class="btn light" data-action="save" data-value="${esc(s.id)}">${icon("star")}${state.saved.includes(s.id) ? "已收藏" : "收藏站点"}</button><button type="button" class="btn light" data-action="compare" data-value="${esc(s.id)}">${icon("compare")}加入对比</button></div></div></section>${
    s.publicUpdates?.length
      ? `<section class="panel sd-side-notices"><header class="sd-panel-head"><h2>${icon("news")}最新公告</h2><button class="sd-report-link" type="button" data-action="detail-section" data-value="updates-heading">全部 ${icon("arrow")}</button></header>${s.publicUpdates
          .slice(0, 3)
          .map(
            (n) =>
              `<button type="button" data-action="detail-section" data-value="updates-heading"><b>${esc(n.title)}</b><time>${esc(sourceDate(n.publishedAt || n.collectedAt))}</time></button>`,
          )
          .join("")}</section>`
      : ""
  }<section class="panel sd-data-note"><h3>${icon("shield")}数据怎么看？</h3><p>渠道状态来自服务商公开监控，检测表现来自本站审核公开的报告。来源快照与实测数据分别标注，缺少记录时不推断结果。</p><small>以上资料请以服务商当前公示为准。</small></section></aside></div></div>`;
}
