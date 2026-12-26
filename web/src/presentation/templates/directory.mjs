import {
  homeWorkbench,
  stationModelFamilies,
  stationModelName,
  stationSupportsModel,
} from "./home-workbench.mjs";
import { modelSeriesOverview } from "./model-series.mjs";
import { stationDetail } from "./station-detail.mjs";
import { pricingComparison } from "./pricing-comparison.mjs";
import { stationTestsOverview } from "./station-tests.mjs";
import { PAGE_SIZES, paginateItems } from "../pagination.mjs";
import { rankingFor, rankingComparator } from "../station-ranking.mjs";
import {
  modelBrands,
  modelBrandIcon,
  matchModelProviders,
  renderModelField,
} from "../model-catalog.mjs";
import {
  stationNotices,
  sourceDate,
  sourceLink,
} from "./station-source-ui.mjs";
import {
  modelChannelRows,
  channelTrend,
  channelToolbar,
} from "./model-channel-ui.mjs";
// Pure presentation extracted from the approved front end.
export default function create(window) {
  const document = window.document;
  const matchMedia = window.matchMedia;
  const localStorage = { getItem: () => null };
  const read = (key, fallback) => window.member[key] ?? fallback;
  const write = () => {};
  const state = {
    saved: [],
    compare: [],
    applications: [],
    reviews: [],
    user: null,
    theme: "light",
    query: "",
    kind: "全部",
    payment: "全部",
    model: "全部",
    sort: "recommended",
    view: "list",
    limit: 100,
    modelQuery: "",
    brand: "全部",
    benefit: "全部",
    ...window.member,
    ...window.view,
  };
  const models = window.models;
  const planExamples = window.plans || [];
  const checkHistory = window.member.history || [];
  const detailModelViews = new Map(window.view.detailViews || []);
  const render = () => {};
  const modal = () => {};
  const toast = () => {};

  const $ = (s, root = document) => root.querySelector(s);

  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );

  function descriptionMarkup(value) {
    const text = window.translate(String(value ?? ""));
    let html = "",
      cursor = 0;
    const keywords =
      /Claude(?:\s*code)?|Codex|GPT(?:[-\s]?\d[\w.-]*)?|Gemini|DeepSeek|Grok|Qwen|Kimi|GLM|支付宝|微信(?:付款|支付)?|国内支付|支持开票|极速开票|高并发|高稳定|多模态|注册(?:送测试额度|赠额)|测试额度|新用户赠额/gi;
    for (const match of text.matchAll(keywords)) {
      const word = match[0],
        tone = /^Claude/i.test(word)
          ? "orange"
          : /^(GPT|DeepSeek|Grok)/i.test(word)
            ? "teal"
            : /^(Codex|Gemini|Qwen|Kimi|GLM)/i.test(word)
              ? "purple"
              : "blue";
      html +=
        esc(text.slice(cursor, match.index)) +
        `<span class="description-accent accent-${tone}">${esc(word)}</span>`;
      cursor = match.index + word.length;
    }
    return html + esc(text.slice(cursor));
  }

  let storageWarning = false;

  const icons = {
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
    arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    star: '<path d="m12 3 2.8 5.8 6.4.9-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3-4.6-4.5 6.4-.9Z"/>',
    compare:
      '<path d="M8 3v18m8-18v18M3 7h10M11 17h10M5 5 3 7l2 2m14 6 2 2-2 2"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    list: '<path d="M4 5h16M4 12h16M4 19h16"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    globe:
      '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
    bolt: '<path d="m13 2-9 12h7l-1 8 10-13h-7Z"/>',
    shield:
      '<path d="m12 3 8 3v6c0 5-8 9-8 9S4 17 4 12V6Z"/><path d="m8 12 3 3 5-6"/>',
  };

  const icon = (n) =>
    `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[n] || icons.arrow}</svg>`;

  icons.wallet =
    '<path d="M20 8V5H5a2 2 0 0 0 0 4h16v11H5a2 2 0 0 1-2-2V7"/><path d="M21 12h-6v4h6"/>';

  icons.calendar =
    '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18"/>';

  icons.receipt =
    '<path d="M5 3h14v18l-3-2-4 2-4-2-3 2V3Zm4 5h6m-6 4h6m-6 4h3"/>';

  icons.sliders =
    '<path d="M3 6h5m4 0h9M3 18h9m4 0h5"/><circle cx="10" cy="6" r="2"/><circle cx="14" cy="18" r="2"/>';

  const brandFiles = Object.fromEntries(
    modelBrands.map((b) => [b.key, b.file]),
  );
  const brandIcon = modelBrandIcon;

  icons.key =
    '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9m-4 4 3 3m-6 0 3 3"/>';

  icons.user =
    '<circle cx="12" cy="8" r="3.5"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>';

  icons.book =
    '<path d="M12 6c-3-3-7-3-9-2v15c3-1 6-1 9 2 3-3 6-3 9-2V4c-2-1-6-1-9 2Zm0 0v15"/>';

  icons.gift =
    '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13m0-13H8a3 3 0 1 1 4-3Zm0 0h4a3 3 0 1 0-4-3Z"/>';

  Object.assign(icons, {
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>',
    calculator:
      '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 10h2m4 0h2M8 14h2m4 0h2M8 18h2m4 0h2"/>',
    categoryAll:
      '<path d="M4 4h6v6H4Zm10 0h6v6h-6ZM4 14h6v6H4Zm10 0h6v6h-6Z"/>',
    categoryCare:
      '<path d="M12 18 4.5 11A4.7 4.7 0 0 1 12 5.4 4.7 4.7 0 0 1 19.5 11ZM3 20h18"/>',
    categoryEnterprise:
      '<path d="M4 21V7l8-4v18M12 9h8v12M2 21h20M7 9h2m-2 4h2m-2 4h2m6-4h2m-2 4h2"/>',
    categoryRocket:
      '<path d="M13 5c3-3 7-2 7-2s1 4-2 7l-6 6-5-5Zm-5 5H4l-2 5h5m7 1v4l-5 2v-5M5 18l-2 3"/><circle cx="15.5" cy="7.5" r="1.5"/>',
    categoryBonus:
      '<path d="M3 10h18v4H3Zm2 4v7h14v-7M12 10v11M12 10H8a3 3 0 1 1 3-3Zm0 0h4a3 3 0 1 0-3-3M20 2v4m-2-2h4"/>',
    building:
      '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 21v-4h6v4M8 7h1m6 0h1M8 11h1m6 0h1"/>',
    wallet:
      '<path d="M20 7V5a2 2 0 0 0-2-2L5 5a3 3 0 0 0-2 3v10a3 3 0 0 0 3 3h14V7H6a2 2 0 0 1 0-4"/><path d="M20 11h-6v6h6m-3-3h.01"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3ZM9 7h6m-6 4h6m-6 4h3"/>',
    refund: '<path d="M3 9h11a6 6 0 0 1 0 12h-4M3 9l5-5M3 9l5 5"/>',
    calendar:
      '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18m-14 4h2m4 0h2"/>',
    layers: '<path d="m12 3 10 5-10 5L2 8Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
    database:
      '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 4 16 4 16 0V5M4 12v7c0 4 16 4 16 0v-7"/>',
    activity: '<path d="M2 12h5l3-8 4 16 3-8h5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    chat: '<path d="M21 11a9 9 0 0 1-9 9H3l2-5a9 9 0 1 1 16-4Z"/><path d="M8 10h8m-8 4h5"/>',
    quote: '<path d="M10 5H4v7h5c0 4-2 6-5 7m16-14h-6v7h5c0 4-2 6-5 7"/>',
    news: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M7 8h10M7 12h4m-4 4h4m4-4h2m-2 4h2"/>',
    sliders:
      '<path d="M4 7h16M4 17h16"/><circle cx="8" cy="7" r="3"/><circle cx="16" cy="17" r="3"/>',
  });

  const sourceMeta = window.KUGNI_SOURCE;

  const sites = sourceMeta.sites.map((s) => ({
    ...s,
    pay: s.payments.map((p) => p.name).join(" / ") || "未公开",
  }));

  const brandOptions = [
    "GPT",
    "Claude",
    "Gemini",
    "DeepSeek",
    "Grok",
    "Qwen",
    "Kimi",
    "GLM",
  ];

  const fmtLatency = (s) =>
    s.latency == null
      ? "未记录"
      : s.latency >= 1000
        ? (s.latency / 1000).toFixed(1) + " s"
        : s.latency + " ms";

  const rateLabel = (s) => (s.rate == null ? "未公开" : s.rate + "×");

  const dilutionValue = (s) =>
    typeof s.dilutionRate === "number" &&
    Number.isFinite(s.dilutionRate) &&
    s.dilutionRate >= 0 &&
    s.dilutionRate <= 100 &&
    Number.isInteger(s.dilutionSampleCount) &&
    s.dilutionSampleCount > 0
      ? s.dilutionRate
      : null;

  const dilutionLabel = (s) =>
    dilutionValue(s) == null ? "未检测" : dilutionValue(s).toFixed(1) + "%";

  const dilutionMetric = (s) =>
    `<div class="dilution-metric ${dilutionValue(s) == null ? "unmeasured" : "measured"}"><strong>${dilutionValue(s) == null ? "—" : dilutionValue(s).toFixed(1) + "<small>%</small>"}</strong><span>${dilutionValue(s) == null ? "未检测" : s.dilutionSampleCount + " 次检测"}</span></div>`;

  icons.brain =
    '<path d="M12 5a3 3 0 0 0-5-2 3 3 0 0 0-3 4 4 4 0 0 0-1 7 4 4 0 0 0 4 6 3 3 0 0 0 5 1V5Zm0 0a3 3 0 0 1 5-2 3 3 0 0 1 3 4 4 4 0 0 1 1 7 4 4 0 0 1-4 6 3 3 0 0 1-5 1M7 8l2 2m-4 5h3m9-7-2 2m4 5h-3"/>';

  const testingStatus = (station) => stationTestsOverview(station, esc);

  const paymentIcons = (s) =>
    s.payments.length
      ? `<div class="payment-icons">${s.payments.map((p) => `<img src="${esc(p.icon)}" alt="${esc(p.name)}" title="${esc(p.name)}" width="20" height="20">`).join("")}</div>`
      : '<span class="not-published">未公开</span>';

  let toastTimer;

  let pendingHomeCheck = null;

  const detailModelPageSize = 12;

  const button = (text, action, value = "", cls = "btn") =>
    `<button type="button" class="${cls}" data-action="${action}" data-value="${esc(value)}">${text}</button>`;

  const brand = `<a class="brand" href="#/" aria-label="UGNI · KUGNI"><span class="brand-mark" aria-hidden="true"><img src="favicon.svg" alt="" width="36" height="36"></span><span class="brand-word">UGNI</span></a>`;

  const empty = (title, desc, link = "#/", label = "去发现站点", action = "") =>
    `<div class="empty">${icon("search")}<h2>${title}</h2><p>${desc}</p>${action ? button(label + " " + icon("arrow"), action, "", "btn light small") : `<a class="btn light small" href="${link}">${label} ${icon("arrow")}</a>`}</div>`;

  const notice = (text) =>
    `<div class="notice">${icon("shield")}<span>${text}</span></div>`;

  const pageHead = (en, title, desc, action = "") =>
    `<div class="page-head"><div><h1>${title}</h1><p>${desc}</p></div>${action}</div>`;

  const page = (content) => `<div class="container page">${content}</div>`;

  const logo = (s) =>
    `<span class="site-logo"><img data-site-logo src="${esc(s.logo)}" alt="${esc(s.name)} Logo" width="40" height="40"><span class="logo-fallback">${icon("globe")}</span></span>`;

  const saveBtn = (s) =>
    `<button class="save-btn ${state.saved.includes(s.id) ? "saved" : ""}" data-action="save" data-value="${s.id}" aria-label="${state.saved.includes(s.id) ? "取消收藏" : "收藏"} ${esc(s.name)}" aria-pressed="${state.saved.includes(s.id)}">${icon("star")}</button>`;

  const compareBtn = (s) =>
    button(
      `${icon("compare")} ${state.compare.includes(s.id) ? "已加入" : "加入对比"}`,
      "compare",
      s.id,
      `compare-btn ${state.compare.includes(s.id) ? "on" : ""}`,
    );

  const externalArrow =
    '<svg class="station-external-arrow" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4h9v9M16 4 5 15M12 16H4V8"/></svg>';
  function stationName(s, className) {
    return `<a class="${className}" data-station-id="${esc(s.id)}" ${s.promotion ? "data-partner-go" : ""} href="${s.promotion ? `/go/${esc(s.promotion.id)}/?position=rank_top` : esc(s.url)}" target="_blank" rel="${s.promotion ? "sponsored nofollow " : ""}noopener noreferrer"><span>${esc(s.name)}</span>${externalArrow}</a>`;
  }
  function stationBenefit(s) {
    const benefit = s.listBenefit || s.signupBonus;
    return benefit
      ? `<small class="table-sub station-benefit" title="${esc(benefit)}">${icon("gift")}<span>${esc(benefit)}</span></small>`
      : s.listedAt
        ? `<small class="table-sub station-listed">${window.locale === "en" ? "Listed" : "收录于"} ${esc(s.listedAt)}</small>`
        : "";
  }
  function stationDetailLink(s, className = "ledger-open") {
    return `<a class="${className}" data-station-detail data-station-id="${esc(s.id)}" href="#/site/${s.id}" aria-label="查看 ${esc(s.name)} 详情">${icon("arrow")}</a>`;
  }

  function card(s) {
    const r = rankingFor(s, state.model);
    const uptime = r.availability ?? s.uptime;
    const latency =
      r.availability != null
        ? r.latencyMs == null
          ? "—"
          : Number(r.latencyMs.toFixed(0)) + " ms"
        : fmtLatency(s);
    return `<article class="site-card" data-directory-entry${s.promotion ? ` data-partner-id="${esc(s.promotion.id)}" data-partner-position="rank_top"` : ""}><div class="card-top"><span class="card-rank">${s.promotion ? "赞助" : String(s.rank).padStart(2, "0")}</span>${logo(s)}<div class="site-title"><h3>${stationName(s, "station-name-link")}</h3>${stationBenefit(s)}</div>${saveBtn(s)}</div><p class="card-desc">${esc(s.desc)}</p><div class="card-metrics"><div><div class="metric-value green">${uptime == null ? "—" : uptime.toFixed(2)}<small>%</small></div><div class="metric-label">${r.availability != null ? (window.locale === "en" ? "Request success" : "请求可用率") : "来源可用率"}</div></div><div><div class="metric-value">${latency}</div><div class="metric-label">${r.availability != null ? (window.locale === "en" ? "TTFT" : "首字延迟") : "来源延迟"}</div></div><div><div class="metric-value">${dilutionValue(s) == null ? "—" : dilutionLabel(s)}</div><div class="metric-label">掺水率${dilutionValue(s) == null ? " · 未检测" : ""}</div></div></div><div class="card-bottom"><div class="model-dots">${s.models
      .slice(0, 5)
      .map((m) => brandIcon(m, "model-dot"))
      .join(
        "",
      )}${modelToggle(s)}</div>${s.promotion ? `<a class="partner-rank-visit" data-partner-go href="/go/${esc(s.promotion.id)}/?position=rank_top" rel="sponsored nofollow noopener noreferrer" target="_blank">访问站点 ↗</a>` : `<div class="card-directory-actions">${compareBtn(s)}${stationDetailLink(s, "card-detail-link")}</div>`}${s.promotion ? stationDetailLink(s, "card-detail-link") : ""}</div>${modelPanel(s)}</article>`;
  }

  function modelToggle(s) {
    const open = window.view.stationModelSlug === s.slug;
    const text =
      s.modelCount == null
        ? window.locale === "en"
          ? "Models pending sync"
          : "型号待同步"
        : `${s.modelCount} ${window.locale === "en" ? "models" : "个模型"}`;
    return `<button type="button" class="station-model-toggle" data-station-models="${esc(s.slug)}" aria-expanded="${open}" aria-controls="station-model-panel-${esc(s.slug)}">${esc(text)}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg></button>`;
  }
  function modelPanel(s) {
    return window.view.stationModelSlug === s.slug
      ? `<div class="station-model-panel" id="station-model-panel-${esc(s.slug)}" data-station-model-panel="${esc(s.slug)}" data-loading="${window.locale === "en" ? "Loading models…" : "正在加载具体型号…"}"></div>`
      : "";
  }

  const publicRateSummaries = new Map();

  function publicRates(s) {
    if (s.minimumRate != null) return { min: s.minimumRate, groups: [] };
    if (publicRateSummaries.has(s.id)) return publicRateSummaries.get(s.id);
    const table = s.publicModelTable,
      index = table?.headers.indexOf("倍率") ?? -1;
    const entries =
      index < 0
        ? []
        : table.rows.flatMap((r) => {
            const match = String(r.cells[index] || "")
              .trim()
              .match(/^(\d+(?:\.\d+)?)\s*[x×]$/i);
            return match
              ? [{ brand: r.brand || "其他", value: Number(match[1]) }]
              : [];
          });
    const brands = [...new Set(entries.map((r) => r.brand))].sort((a, b) => {
      const ai = brandOptions.indexOf(a),
        bi = brandOptions.indexOf(b);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    });
    const groups = brands.map((brand) => {
      const values = entries
        .filter((r) => r.brand === brand)
        .map((r) => r.value);
      return { brand, min: Math.min(...values), max: Math.max(...values) };
    });
    const result = {
      min: entries.length ? Math.min(...entries.map((r) => r.value)) : null,
      groups,
    };
    publicRateSummaries.set(s.id, result);
    return result;
  }

  const rateNumber = (n) => String(Number(n.toFixed(4)));

  function ledgerStability(s, model = state.model) {
    const r = rankingFor(s, model),
      measured = r.availability != null;
    const uptime = measured ? r.availability : s.uptime;
    const availability = Number.isFinite(uptime)
      ? Math.min(100, Math.max(0, uptime))
      : null;
    const barLabel = measured
      ? window.locale === "en"
        ? "30-day measured request success ratio, not a timeline"
        : "近30天实测请求可用率比例，不代表分时监测历史"
      : window.locale === "en"
        ? "Source availability snapshot, not a timeline"
        : "来源可用率快照，不代表分时监测历史";
    const statusBar = `<div class="snapshot-status-bar" role="meter" aria-label="${esc(barLabel)}" aria-valuemin="0" aria-valuemax="100" ${availability == null ? "" : `aria-valuenow="${availability}"`} title="${esc(barLabel)}：${availability == null ? "—" : availability.toFixed(2) + "%"}">${Array.from({ length: 20 }, (_, i) => `<i aria-hidden="true"><span style="width:${Math.min(100, Math.max(0, (availability ?? 0) * 20 - i * 100))}%"></span></i>`).join("")}</div>`;
    if (measured)
      return `<div class="ledger-stability"><div class="stability-value"><b>${availability.toFixed(2)}<small>%</small></b><span>${window.locale === "en" ? "Request success" : "请求可用率"}</span></div>${statusBar}<small class="stability-source">${window.locale === "en" ? "Measured · 30 days" : "本站实测 · 近30天"}</small><div class="stability-latency">${icon("clock")}<span>${window.locale === "en" ? "TTFT" : "首字延迟"}</span><b>${r.latencyMs == null ? "—" : Number(r.latencyMs.toFixed(0)) + " ms"}</b></div></div>`;
    return `<div class="ledger-stability"><div class="stability-value"><b>${availability == null ? "—" : availability.toFixed(2) + "<small>%</small>"}</b><span>可用率</span></div>${statusBar}<small class="stability-source" title="${esc(s.sourceDate || "")} ${window.locale === "en" ? "source snapshot, not a live measurement" : "来源快照，非本站实时探测"}">${window.locale === "en" ? "Snapshot" : "来源快照"} · ${esc((s.sourceDate || "").slice(0, 10) || "—")}</small><div class="stability-latency">${icon("clock")}<span>平均延迟</span><b>${fmtLatency(s)}</b></div></div>`;
  }

  function siteTable(list, rankingModel = state.model) {
    return `<div class="table-wrap station-table service-ledger"><table><colgroup>${["provider", "rate", "description", "testing", "stability", "models", "actions"].map((column) => `<col class="ledger-col-${column}">`).join("")}</colgroup><thead><tr><th>服务商</th><th title="公开模型分组中的最低值，仅适用于对应模型与分组">最低倍率</th><th>服务简介</th><th title="查看已审核公开的模型指纹和动画测试历史">模型检测</th><th>稳定性 / 延迟</th><th>模型覆盖</th><th>操作</th></tr></thead><tbody>${list
      .map(
        (s) =>
          `<tr data-directory-entry${s.promotion ? ` data-partner-id="${esc(s.promotion.id)}" data-partner-position="rank_top" class="partner-rank-row"` : ""}><td><div class="provider-cell"><span class="provider-order">${s.promotion ? '<span class="partner-rank-label">赞助</span>' : String(s.rank).padStart(2, "0")}</span>${logo(s)}<div class="provider-identity">${stationName(s, "table-name")}${stationBenefit(s)}${s.promotion ? `<small class="partner-rank-category">${esc(s.kind)}</small>` : ""}</div></div></td><td class="lowest-rate-cell"><div class="lowest-model-rate ${publicRates(s).min == null ? "unknown" : ""}" title="仅表示公开分组最低值，具体模型报价请查看详情">${publicRates(s).min == null ? "—" : rateNumber(publicRates(s).min) + "<small>×</small>"}</div><span>${publicRates(s).min == null ? "暂无公开倍率" : "公开分组最低"}</span></td><td class="ledger-description-cell"><p class="ledger-description" title="${esc(s.desc)}">${descriptionMarkup(s.desc)}</p></td><td class="testing-cell">${testingStatus(s)}</td><td>${ledgerStability(s, rankingModel)}</td><td class="ledger-models"><div class="model-dots">${s.models
            .slice(0, 6)
            .map((m) => brandIcon(m, "model-dot"))
            .join(
              "",
            )}${s.models.length > 6 ? `<span class="more-brands" title="${esc(s.models.slice(6).join(" / "))}">+${s.models.length - 6}</span>` : ""}</div>${modelToggle(s)}</td><td><div class="ledger-actions">${s.promotion ? `<a class="partner-rank-visit" data-partner-go href="/go/${esc(s.promotion.id)}/?position=rank_top" rel="sponsored nofollow noopener noreferrer" target="_blank">访问站点 ↗</a>` : ""}${saveBtn(s)}${compareBtn(s)}${stationDetailLink(s)}</div></td></tr>${window.view.stationModelSlug === s.slug ? `<tr class="station-model-expansion"><td colspan="7">${modelPanel(s)}</td></tr>` : ""}`,
      )
      .join("")}</tbody></table></div>`;
  }

  function accountContext() {
    return {
      state,
      read,
      write,
      esc,
      icon,
      render,
      toast,
      modal,
      sites,
      checkHistory,
      models,
      brands: brandOptions,
      brandIcon,
      logo,
    };
  }

  function header() {
    const section =
      window.KUGNI_ROUTER.hash.slice(1).split("?")[0].split("/")[1] || "home";

    return `<div class="container header-inner">${brand}
  ${window.KUGNI_NAVIGATION.render(section)}
  <button type="button" class="header-search search-launcher" id="global-search-trigger" aria-labelledby="global-search-label global-search-shortcut" aria-haspopup="dialog" aria-controls="discovery-search">${icon("search")}<span id="global-search-label">搜索站点 / 模型</span><kbd id="global-search-shortcut">Ctrl K</kbd></button>
  <div class="header-actions"><button class="icon-btn" data-action="theme" aria-label="切换明暗主题">${icon("sun")}</button>${window.KUGNI_ACCOUNT.header(accountContext())}${window.KUGNI_NAVIGATION.toggle()}</div>
 </div>`;
  }

  function footer() {
    return window.KUGNI_SITE.footer(brand, brandIcon);
  }

  function tray() {
    return !/^#\/(?:compare|check)(?:[/?]|$)/.test(window.KUGNI_ROUTER.hash) &&
      state.compare.length
      ? `<div class="compare-tray"><span>${icon("compare")} 已选择 ${state.compare.length} / 4</span><div class="selected-items">${state.compare
          .map((id) => {
            const s = sites.find((s) => s.id === id);
            return button(`${esc(s.name)} ×`, "compare", id, "selected-chip");
          })
          .join(
            "",
          )}</div>${button("清空", "clear-compare", "", "text-link")}<a class="btn lime small" href="#/compare">开始对比 ${icon("arrow")}</a></div>`
      : "";
  }

  function pills(values, current, action) {
    return `<div class="pills">${values.map((v) => button(`${brandIcon(v)}${v}`, action, v, `pill ${current === v ? "active" : ""}`)).join("")}</div>`;
  }

  function filteredSites() {
    const category = window.KUGNI_CONFIG.categories.find(
      (item) => item.name === state.kind,
    );
    const categorySlug = category?.canonicalSlug || category?.slug;
    const matchesCategory = (site) => {
      if (state.kind === "全部") return true;
      if (categorySlug)
        return (site.categories || [site.category]).includes(categorySlug);
      return (
        site.kind === state.kind ||
        (state.kind === "企业稳定站" && site.tags.includes("稳定企业向")) ||
        site.tags.some((tag) => tag.includes(state.kind)) ||
        (state.kind === "可开发票" && site.invoice.includes("是")) ||
        (state.kind === "国内支付" &&
          site.payments.some((payment) =>
            ["alipay", "wechat", "bankcard", "bank", "banktransfer"].includes(
              payment.key,
            ),
          ))
      );
    };
    return sites
      .filter(
        (s) =>
          matchesCategory(s) &&
          (state.payment === "全部" ||
            s.payments.some((p) => p.key === state.payment)) &&
          stationSupportsModel(s, state.model) &&
          `${s.name} ${s.domain} ${s.desc} ${s.models.join(" ")} ${(s.catalogModelIds || []).join(" ")} ${s.tags.join(" ")}`
            .toLowerCase()
            .includes(state.query.toLowerCase().trim()),
      )
      .sort(rankingComparator(state.sort, state.model));
  }

  function filterMenu(menu, label, options, current, optionHref) {
    const selectedOption = options.find(([value]) => value === current) || options[0];
    const optionLabel = ([value, name, brand]) => {
      const mark = menu === "model" && value !== "全部"
        ? modelBrandIcon(value, "filter-model-icon", brand)
        : "";
      return `${mark ? `<span class="filter-model-mark" aria-hidden="true">${mark}</span>` : ""}<span class="filter-name">${esc(name)}</span>`;
    };
    const set = current !== (menu === "sort" ? "recommended" : "全部");
    const panel = optionHref ? 'role="group"' : 'role="listbox"';
    const trigger = optionHref ? "" : 'aria-haspopup="listbox"';
    const choices = options.map((option) => {
      const [value] = option;
      const selected = value === current;
      const style = `class="filter-option${selected ? " active" : ""}"`;
      const content = `<span class="filter-value">${optionLabel(option)}</span>${icon("check")}`;
      return optionHref
        ? `<a ${style} href="${optionHref(value)}"${selected ? ' aria-current="true"' : ""}>${content}</a>`
        : `<button type="button" role="option" ${style} aria-selected="${selected}" data-action="menu-pick" data-menu="${menu}" data-value="${esc(value)}">${content}</button>`;
    }).join("");
    return `<div class="filter-menu${set ? " is-set" : ""}"><button type="button" class="filter-trigger" data-action="menu" ${trigger} aria-expanded="false" title="${esc(selectedOption[1])}">${menu !== "sort" ? `<span class="filter-kicker">${esc(label)}</span>` : ""}<span class="filter-value">${optionLabel(selectedOption)}</span><svg class="filter-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button><div class="filter-panel" ${panel} aria-label="${esc(label)}">${choices}</div></div>`;
  }

  function directoryHref(path, overrides = {}) {
    const query = params();
    query.delete("category");
    for (const [key, value, fallback] of [
      ["page", overrides.page, 1],
      ["q", overrides.query ?? state.query, ""],
      ["model", overrides.model ?? state.model, "全部"],
      ["payment", state.payment, "全部"],
      ["sort", state.sort, "recommended"],
      ["view", state.view, "list"],
    ]) {
      query.delete(key);
      if (value && value !== fallback) query.set(key, String(value));
    }
    if (overrides.reset) query.delete("payment");
    return esc(path + (query.size ? "?" + query.toString() : "") + "#directory");
  }

  function directoryPath(category) {
    const slug = category?.canonicalSlug || category?.slug;
    return slug ? "/stations/categories/" + slug + "/" : "/stations/";
  }

  function directoryToolbar(filtered, inPlace = false) {
    const categories = [
      { name: "全部", icon: "categoryAll", tone: "neutral" },
      ...window.KUGNI_CONFIG.categories,
    ];
    const payments = [
      ["全部", "不限"],
      ["alipay", "支付宝"],
      ["wechatpay", "微信"],
      ["usdt", "USDT"],
      ["bankcard", "银行卡"],
      ["corporate", "对公转账"],
      ["paypal", "PayPal"],
    ];
    const order = [
      [
        "recommended",
        state.model !== "全部"
          ? window.locale === "en"
            ? "Model test ranking"
            : "模型实测排名"
          : window.locale === "en"
            ? "Overall ranking"
            : "综合排名",
      ],
      ["score", window.locale === "en" ? "Test score first" : "实测分数优先"],
      ["latency", "延迟优先"],
      ["uptime", "可用率优先"],
      ["models", "模型数量优先"],
    ];
    const english = window.locale === "en";
    const currentPath = directoryPath(categories.find(({ name }) => name === state.kind));
    const modelBrandsById = new Map(window.modelChoices.map(({ id, brand }) => [id, brand]));
    const modelIds = new Set([
      ...stationModelFamilies.filter((family) =>
        sites.some((site) => site.models.includes(family)),
      ),
      ...modelBrandsById.keys(),
    ]);
    if (state.model !== "全部") modelIds.add(state.model);
    const models = [
      ["全部", english ? "Any" : "不限"],
      ...Array.from(modelIds, (id) => [id, stationModelName(id), modelBrandsById.get(id)]),
    ];
    const modelHref = inPlace ? undefined : (model) => directoryHref(currentPath, { model });
    const modelFilter = `<div class="catalog-model">${filterMenu("model", english ? "Model" : "模型", models, state.model, modelHref)}</div>`;
    const reset = !filtered
      ? ""
      : !inPlace && state.model !== "全部"
        ? (state.query || state.payment !== "全部"
          ? `<a class="text-link" href="${directoryHref(currentPath, { model: "全部", query: "", reset: true })}">重置筛选</a>`
          : "")
        : button("重置筛选", "reset", "", "text-link");
    const categoryChip = (category) => {
      const selected = state.kind === category.name;
      const attributes = `class="category-chip ${selected ? "active" : ""}" data-tone="${esc(category.tone || "neutral")}" data-value="${esc(category.name)}"`;
      const content = `<span class="category-symbol">${icon(category.icon)}</span><span>${esc(category.name)}</span>`;
      return inPlace
        ? `<button type="button" ${attributes} data-action="home-category" aria-pressed="${selected}">${content}</button>`
        : `<a ${attributes} href="${directoryHref(directoryPath(category))}" ${selected ? 'aria-current="page"' : ""}>${content}</a>`;
    };
    return `<div class="catalog-toolbar"><nav class="catalog-categories" aria-label="站点分类"><div class="pills">${categories.map(categoryChip).join("")}</div></nav><div class="catalog-controls">${reset}${modelFilter}<div class="catalog-payment">${filterMenu("payment", "支付方式", payments, state.payment)}</div><div class="result-controls">${filterMenu("sort", "站点排序", order, state.sort)}<div class="view-switch">${[
      ["grid", "卡片视图"],
      ["list", "表格视图"],
    ]
      .map(
        ([view, label]) =>
          `<button type="button" aria-label="${label}" data-action="view" data-value="${view}" aria-pressed="${state.view === view}" class="${state.view === view ? "active" : ""}">${icon(view)}</button>`,
      )
      .join(
        "",
      )}</div></div></div>${state.query ? `<p class="catalog-active-filters" role="status">${esc((english ? "Search: " : "搜索：") + state.query)}</p>` : ""}</div>`;
  }

  function homeHero(english) {
    const copy = (zh, en) => english ? en : zh;
    return `<section class="home-discovery-hero"><div><div class="home-ecosystems">${sites.length}${copy(" 家服务商", " providers")} · ${brandOptions.length}${copy(" 类模型生态", " model families")}</div><h1>${copy("API 中转站", "API relay ")}<em>${copy("检测与排名", "tests and rankings")}</em></h1><p>${copy("按模型找中转站，查看报价、渠道状态和公开实测。", "Find API providers by model, compare prices, and check channel status and public tests.")}</p></div>
      <div class="home-hero-sponsor"><a class="home-sponsor-invite" href="/business/"><span><small>${copy("广告位", "Sponsor slot")}</small><strong>${copy("多模型 API 接入", "Multi-model API access")}</strong><span>${copy("了解商务合作", "Sponsorship information")} ↗</span></span><span class="home-sponsor-art" aria-hidden="true">${icon("layers")}${icon("activity")}</span></a><div data-partner-slot="home_sponsor"></div></div></section>`;
  }

  function home(directoryOnly = false, category = null) {
    let list = filteredSites();
    const rankAd = window.view.rankAd;
    const publicCategory =
      state.kind === "公益站" ||
      category?.slug === "public" ||
      category?.canonicalSlug === "public-service";
    const promoted =
      !publicCategory && rankAd
        ? sites.find((s) => s.id === rankAd.stationId)
        : null;
    const matchedPromotion = list.some((station) => station.id === promoted?.id);
    if (promoted && (directoryOnly || !state.query && state.model === "全部" || matchedPromotion))
      list = [
        { ...promoted, promotion: rankAd },
        ...list.filter((s) => s.id !== promoted.id),
      ];
    let naturalRank = 0;
    list = list.map((station) =>
      station.promotion ? station : { ...station, rank: ++naturalRank },
    );
    const pagination = paginateItems(
      list,
      directoryOnly ? state.stationPage : 1,
      PAGE_SIZES.stations,
    );
    const path = directoryPath(
      window.KUGNI_CONFIG.categories.find(({ name }) => name === state.kind),
    );
    const pageHref = (page) => directoryHref(path, { page });
    const english = window.locale === "en";
    const pager = !directoryOnly
      ? `<nav class="catalog-pagination station-pagination home-directory-more" aria-label="${english ? "Full directory" : "完整列表"}"><span>${english ? "Total" : "共"} ${pagination.total} ${english ? "entries" : "条"}</span><a href="${pageHref(1)}">${english ? "Full directory" : "完整列表"} →</a></nav>`
      : pagination.pages > 1
        ? `<nav class="catalog-pagination station-pagination" aria-label="${english ? "Pagination" : "分页"}"><span>${english ? "Total" : "共"} ${pagination.total} ${english ? "entries" : "条"} · ${pagination.page} / ${pagination.pages}</span><div>${pagination.page > 1 ? `<a rel="prev" href="${pageHref(pagination.page - 1)}">← ${english ? "Previous" : "上一页"}</a>` : ""}${pagination.page < pagination.pages ? `<a rel="next" href="${pageHref(pagination.page + 1)}">${english ? "Next" : "下一页"} →</a>` : ""}</div></nav>`
        : "";
    const visible = pagination.rows.map((s, index) => ({
      ...s,
      rank: (pagination.page - 1) * PAGE_SIZES.stations + index + 1,
    }));
    const filtered =
      state.query ||
      state.model !== "全部" ||
      state.payment !== "全部" ||
      (!directoryOnly && state.kind !== "全部");
    return `<div class="container catalog-home${directoryOnly ? "" : " home-discovery"}">
  ${
    directoryOnly
      ? `<header class="catalog-list-heading"><div class="catalog-list-heading-copy"><h1>${esc(category?.title || "API 中转站列表")}</h1><p>${esc(category?.description || window.KUGNI_CONTENT.pages["/sites"].description)}</p></div><div data-partner-slot="list_header"></div></header>`
      : homeHero(english) + homeWorkbench(window, { state, sites, esc, icon })
  }
  ${directoryOnly ? '<div data-partner-slot="list_top"></div>' : ""}<section class="directory catalog-directory" id="directory" aria-label="服务商一览">
   ${directoryToolbar(filtered, !directoryOnly)}
   ${list.length ? (state.view === "grid" ? `<div class="site-grid">${visible.map(card).join("")}</div>` : siteTable(visible)) : empty("未找到匹配站点", category ? "当前来源快照没有符合条件的记录，可重置附加筛选或查看全部站点。" : "试试其他关键词，或重置筛选。", "#/sites", "查看全部站点", directoryOnly ? "" : "reset")}
   ${pager}
   <div class="catalog-data-note"><span>${english ? "Ranking uses reviewed public relay tests from the last 30 days: score 50%, request success 30%, TTFT score 20% (100 / (1 + TTFT ms / 1000)). Model filters use matching test scores. Missing metrics rank later. Source snapshots never affect ranking; sponsored rows are separate." : "近30天同版中转检测：分数50%、请求可用率30%、首字延迟评分20%（100÷[1+毫秒÷1000]）。筛选模型后按对应实测分数排序；指标缺失排后。来源快照不参与排名，赞助单独标注。"}</span></div>
  </section>
 </div>`;
  }

  function detailInfo(s) {
    const unknown = (v) =>
      !v || ["—", "未公开"].includes(v)
        ? '<span class="detail-unknown">未公开</span>'
        : esc(v);
    const facts = [
      {
        key: "kind",
        glyph: "building",
        tone: "purple",
        label: "站点类型",
        value: esc(s.kind),
      },
      {
        key: "payment",
        glyph: "wallet",
        tone: "blue",
        label: "支付方式",
        value: s.payments.length
          ? `<div class="detail-payment-methods">${s.payments.map((p) => `<span title="${esc(p.name)}"><img src="${esc(p.icon)}" alt="${esc(p.name)}" width="20" height="20"><small>${esc(p.name)}</small></span>`).join("")}</div>`
          : unknown(null),
      },
      {
        key: "recharge",
        glyph: "bolt",
        tone: "amber",
        label: "最低充值",
        value: `<span class="detail-money">${unknown(s.minRecharge)}</span>`,
      },
      {
        key: "invoice",
        glyph: "receipt",
        tone: "blue",
        label: "发票",
        value: unknown(s.invoice),
      },
      {
        key: "refund",
        glyph: "refund",
        tone: "green",
        label: "退款政策",
        value: unknown(s.refund),
      },
      {
        key: "listed",
        glyph: "calendar",
        tone: "purple",
        label: "收录时间",
        value: unknown(s.listedAt),
      },
      {
        key: "models",
        glyph: "layers",
        tone: "purple",
        label: "模型生态",
        value: s.models.length
          ? `<div class="detail-brand-marks">${s.models.map((m) => `<span title="${esc(m)}">${brandIcon(m)}<small>${esc(m === "GPT" ? "OpenAI" : m)}</small></span>`).join("")}</div>`
          : unknown(null),
      },
      {
        key: "rate",
        glyph: "sliders",
        tone: "amber",
        label: "统一倍率",
        value: s.rate == null ? unknown(null) : esc(rateLabel(s)),
      },
      {
        key: "source",
        glyph: "database",
        tone: "green",
        label: "数据来源",
        value: `<span class="detail-source-name">公开资料</span><small class="detail-source-date">${esc(s.sourceDate || "")} 资料快照</small>`,
      },
    ];
    return `<dl class="detail-facts">${facts.map(({ key, glyph, tone, label, value }) => `<div class="detail-fact tone-${tone}" data-fact="${key}"><dt><span class="fact-symbol">${icon(glyph)}</span><span class="fact-label">${label}</span></dt><dd class="fact-value">${value}</dd></div>`).join("")}</dl>`;
  }

  function detail(id) {
    const s = sites.find((s) => s.id === id);
    if (!s)
      return page(empty("这个站点还没有收录", "返回目录，探索其他连接。"));
    return stationDetail(s, {
      esc,
      icon,
      logo,
      brandIcon,
      detailInfo,
      sourceModelTable,
      reviews,
      state,
      modelView: detailModelView(s),
    });
  }

  function detailModelView(s) {
    if (!detailModelViews.has(s.id))
      detailModelViews.set(s.id, { brand: "全部", page: 1 });
    const view = {
      mode: s.channelSnapshot?.channels?.length ? "group" : "model",
      range: "24h",
      ...detailModelViews.get(s.id),
    };
    const ranges = s.channelSnapshot?.supportedRanges;
    if (ranges?.length && !ranges.includes(view.range)) view.range = ranges[0];
    return view;
  }

  function sourceModelTable(s) {
    const view = detailModelView(s),
      rows = modelChannelRows(s, view.mode);
    const toolbar = channelToolbar(view, s.channelSnapshot, esc);
    const brands = brandOptions.filter((m) => rows.some((r) => r.brand === m));
    const other = rows.filter((r) => !brandOptions.includes(r.brand));
    const options = ["全部", ...brands, ...(other.length ? ["其他"] : [])];
    if (!options.includes(view.brand)) {
      view.brand = "全部";
      view.page = 1;
    }
    const list = rows.filter(
      (r) =>
        (!view.group || r.group === view.group) &&
        (view.brand === "全部" ||
          (view.brand === "其他"
            ? !brandOptions.includes(r.brand)
            : r.brand === view.brand)),
    );
    const pages = Math.max(1, Math.ceil(list.length / detailModelPageSize));
    view.page = Math.min(Math.max(1, view.page), pages);
    const start = (view.page - 1) * detailModelPageSize,
      visible = list.slice(start, start + detailModelPageSize);
    const filters = `<div class="detail-model-filters" aria-label="按模型生态筛选">${options.map((m) => `<button type="button" class="detail-model-filter ${view.brand === m ? "active" : ""}" data-action="detail-model-brand" data-value="${esc(m)}" aria-pressed="${view.brand === m}">${brandIcon(m)}<span>${esc(m)}</span><small>${m === "全部" ? rows.length : m === "其他" ? other.length : rows.filter((r) => r.brand === m).length}</small></button>`).join("")}</div>`;
    const summary = `<div class="source-model-count" role="status">${view.brand === "全部" ? "公开模型 / 分组明细" : esc(view.brand) + " 模型 / 分组明细"} <b>${list.length}</b> 条${list.length ? `<span>显示 ${start + 1}–${start + visible.length} 条</span>` : ""}</div>`;
    const pricingMeta = s.pricingSnapshot?.collectedAt
      ? `<p class="source-pricing-meta">报价更新于 <time>${esc(sourceDate(s.pricingSnapshot.collectedAt))}</time>（北京时间） · ${s.pricingSnapshot.unitVerified ? "币种与计费单位已核对" : "倍率与动态计费以来源说明为准"} ${sourceLink(s.pricingSnapshot.sourceUrl, esc)}</p>`
      : "";
    if (!rows.length)
      return (
        toolbar +
        filters +
        '<p class="detail-desc">来源页面未列出具体模型与价格。</p>'
      );
    if (!list.length)
      return (
        toolbar +
        filters +
        summary +
        '<div class="detail-model-empty">当前生态没有公开的模型明细，可切换其他模型查看。</div>'
      );
    const numbers = [
      ...new Set([
        1,
        pages,
        ...Array.from({ length: 3 }, (_, i) => view.page + i - 1).filter(
          (n) => n > 0 && n <= pages,
        ),
      ]),
    ].sort((a, b) => a - b);
    const pager = `<nav class="detail-model-pagination" aria-label="模型列表分页"><span>第 ${view.page} / ${pages} 页 · 每页 ${detailModelPageSize} 条</span><div><button type="button" data-action="detail-model-page" data-value="${view.page - 1}" ${view.page === 1 ? "disabled" : ""}>上一页</button>${numbers.map((n, i) => `${i && n - numbers[i - 1] > 1 ? '<span class="page-gap">…</span>' : ""}<button type="button" data-action="detail-model-page" data-value="${n}" ${view.page === n ? 'class="active" aria-current="page"' : ""} aria-label="第 ${n} 页">${n}</button>`).join("")}<button type="button" data-action="detail-model-page" data-value="${view.page + 1}" ${view.page === pages ? "disabled" : ""}>下一页</button></div></nav>`;
    return (
      toolbar +
      filters +
      summary +
      pricingMeta +
      `<div class="table-wrap source-model-table"><table><thead><tr>${[view.mode === "group" ? "分组 / 监测项" : "模型 / 分组", "倍率", "输入/输出", "缓存", "纯度", "延迟", "可用率 / 趋势"].map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${visible.map((r) => `<tr><td><span class="source-model-name">${brandIcon(r.brand)}<span>${view.mode === "group" && r.models?.length ? `<button type="button" class="model-group-link" data-action="detail-model-group" data-value="${esc(r.group)}">${esc(r.cells[0])} <span>›</span></button><small>${r.models.length} 个模型</small>` : `<b>${esc(r.cells[0])}</b>${view.mode === "model" ? `<small>${esc(r.group)}</small>` : `<small>来源监测项</small>`}`}</span></span></td>${[2, 3, 4, 5, 6].map((i) => `<td>${esc(r.cells[i] || "—")}</td>`).join("")}<td>${channelTrend(r.channel, s.channelSnapshot, view.range, esc)}</td></tr>`).join("")}</tbody></table></div>` +
      pager
    );
  }

  function reviews(id) {
    const all = state.reviews.filter((r) => r.site === id);
    return `<details open class="panel sd-fold sd-reviews" data-detail-section="reviews-heading"><summary><h2 id="reviews-heading" tabindex="-1">${icon("chat")}用户评价 <small>${all.length}</small></h2><span>写评价 · 体验与服务回复 ${icon("down")}</span></summary><div class="sd-fold-content"><form class="review-form sd-review-form" id="review-form" data-site="${esc(id)}"><div class="sd-compose-head"><h3>写下你的使用体验</h3><p>模型表现、稳定性、价格或售后，都可以聊聊。</p></div><fieldset class="sd-review-rating"><legend>你的评分</legend><div class="sd-rating-options">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="rating" value="${n}" required aria-label="${n} 星"><span>${n} ★</span></label>`).join("")}</div></fieldset><label class="sd-review-label" for="station-review-text">评论内容</label><textarea id="station-review-text" name="text" rows="4" required minlength="10" maxlength="1500" aria-label="评价内容" aria-describedby="station-review-help" placeholder="分享接入体验、适用场景或遇到的问题，至少10字，请勿填写密钥。"></textarea><div class="sd-review-footer"><span id="station-review-help">${state.user ? "评价审核后公开展示。" : "登录后可发布评价，评价审核后公开展示。"}</span><span data-review-counter>0 / 1500</span></div><div class="sd-review-buttons"><button type="reset" class="sd-report-link">清空内容</button><button type="submit" class="btn primary">发布评价</button></div></form>${all.length ? all.map((r) => `<article class="review"><div class="review-head"><span class="avatar">${icon("user")}</span><b>${esc(r.name)}</b><span class="stars" aria-label="${Number(r.rating)} 星">${"★".repeat(Math.max(0, Math.min(5, Number(r.rating) || 0)))}</span><time>${esc(r.date)}</time></div><p class="detail-desc">${esc(r.text)}</p></article>`).join("") : '<p class="sd-empty">还没有公开评价，来写下第一条吧。</p>'}</div></details>`;
  }

  const providerQuery = window.view.providerQuery ?? params().get("q") ?? "";

  function modelsPage() {
    const en = window.locale === "en";
    return page(`<section class="atlas-page"><div class="atlas-heading"><h1>${en ? "Model families" : "模型系列"}</h1><p>${en ? "Choose a family, then a specific model to see its specifications and prices." : "选择模型系列，再按具体型号查看参数与价格。"}</p></div><div class="series-model-links">${models.map(m => `<a href="#/model/${esc(m.id)}">${brandIcon(m.brand)}<span>${esc(m.name)}</span><span>→</span></a>`).join("")}</div></section>`);
  }

  function pagedModelProviders(list, model, query) {
    const pagination = paginateItems(list, state.stationPage, PAGE_SIZES.stations);
    const href = (page) => {
      const search = params();
      search.set("page", String(page));
      if (query) search.set("q", query);
      else search.delete("q");
      return esc(
        window.KUGNI_ROUTER.pathURL(window.KUGNI_ROUTER.hash.split("?")[0]) +
          "?" + search.toString() + "#model-providers",
      );
    };
    const english = window.locale === "en";
    const pager = pagination.pages > 1
      ? `<nav class="catalog-pagination station-pagination" aria-label="${english ? "Pagination" : "分页"}"><span>${english ? "Total" : "共"} ${pagination.total} ${english ? "entries" : "条"} · ${pagination.page} / ${pagination.pages}</span><div>${pagination.page > 1 ? `<a rel="prev" href="${href(pagination.page - 1)}">← ${english ? "Previous" : "上一页"}</a>` : ""}${pagination.page < pagination.pages ? `<a rel="next" href="${href(pagination.page + 1)}">${english ? "Next" : "下一页"} →</a>` : ""}</div></nav>`
      : "";
    const rows = pagination.rows.map((station, index) => ({
      ...station,
      rank: (pagination.page - 1) * PAGE_SIZES.stations + index + 1,
    }));
    return siteTable(rows, model) + pager;
  }

  function modelProviders(record) {
    const matches = matchModelProviders(record.model, sites);
    const all = matches.exact.length ? matches.exact : matches.related;
    const query = (params().get("q") || "").trim();
    const list = all
      .filter((site) =>
        `${site.name} ${site.domain}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      )
      .sort(rankingComparator("score", record.model.modelId))
      .map((site, index) => ({ ...site, rank: index + 1 }));
    const title = matches.exact.length ? "支持该型号的中转站" : "同系列中转站";
    const description = matches.exact.length
      ? "按已收录的具体型号匹配；价格分组与可用性请查看站点详情。"
      : "按模型系列匹配；尚未收录此型号的精确报价，请到站点详情核对支持情况。";
    return {
      count: all.length,
      exact: matches.exact.length > 0,
      html: `<section class="catalog-providers" id="model-providers"><div class="atlas-provider-heading"><div><h2>${title} <small>${all.length} 家</small></h2><p>${description}</p></div><form class="atlas-search" data-catalog-filter method="get"><input name="q" value="${esc(query)}" placeholder="搜索服务商名称或域名" aria-label="搜索服务商"><button type="submit">${icon("search")} 搜索</button></form></div>${list.length ? pagedModelProviders(list, record.model.modelId, query) : `<div class="catalog-empty">${query ? "未找到匹配服务商" : "暂未收录匹配的中转站"}<p><a href="/stations/">查看全部中转站 →</a></p></div>`}</section>`,
    };
  }

  function modelDetail(id) {
    const m = models.find((m) => m.id === id);
    if (!m)
      return page(
        empty(
          "模型不存在",
          "返回资料库查看全部模型。",
          "#/models",
          "模型资料库",
        ),
      );
    const list = sites
      .filter(
        (s) =>
          s.models.includes(m.brand) &&
          `${s.name} ${s.domain}`
            .toLowerCase()
            .includes(providerQuery.toLowerCase()),
      )
      .sort(rankingComparator("score", m.brand))
      .map((site, index) => ({ ...site, rank: index + 1 }));
    const all = sites.filter(s => s.models.includes(m.brand));
    const en = window.locale === "en";
    return page(
      modelSeriesOverview({ model: m, stations: all, catalog: window.seriesModels, locale: window.locale, esc, brandIcon }) +
      `<div class="atlas-provider-heading" id="model-providers"><div><h2>${en ? "Providers in this family" : "该系列的服务商"} <small>${all.length} ${en ? "providers" : "家"}</small></h2><p>${en ? "Ranked by reviewed tests in this family; check each provider for exact versions and groups." : "按该系列已审核实测排序；具体支持型号与分组请查看站点详情。"}</p></div><form id="provider-search" class="atlas-search" method="get">${icon("search")}<input name="q" value="${esc(providerQuery)}" placeholder="${en ? "Search providers or domains" : "搜索服务商名称或域名"}" aria-label="${en ? "Search providers" : "搜索服务商"}"><button>${en ? "Search" : "搜索"}</button></form></div>${list.length ? pagedModelProviders(list, m.brand, providerQuery) : empty(en ? "No matching providers" : "未找到服务商", en ? "Try another name or domain." : "试试其他站点名称或域名。", "#/model/" + m.id, en ? "Back to family" : "返回模型系列")}</section>`,
    );
  }

  const planFilters = {
    seller: "全部",
    type: "全部",
    brand: "全部",
    model: "全部",
    price: "全部",
  };

  let selectedPlans = [];

  const planEditorial = {
    p1: {
      brief: "围绕单个问题反复讨论，从代码解释到文档整理。",
      uses: ["代码问答", "文档解读"],
      billing: "月度订阅",
      access: "对话式协作",
      note: "适合个人日常使用",
    },
    p2: {
      brief: "面向连续调试与代码梳理，保持较长的协作过程。",
      uses: ["仓库梳理", "多轮调试"],
      billing: "月度订阅",
      access: "长任务协作",
      note: "适合频繁切换开发任务",
    },
    p3: {
      brief: "把需求说明、内容写作与代码辅助放在同一流程。",
      uses: ["需求整理", "代码解释"],
      billing: "月度订阅",
      access: "通用工作助手",
      note: "适合写作与开发交替使用",
    },
    p4: {
      brief: "先拆解复杂目标，再逐步比较方案、推进任务。",
      uses: ["任务拆解", "方案推演"],
      billing: "月度订阅",
      access: "复杂项目协作",
      note: "适合需要深入推演的项目",
    },
    p5: {
      brief: "围绕编辑器中的小任务，完成补全、修改和排错。",
      uses: ["轻量补全", "错误排查"],
      billing: "月度编程套餐",
      access: "编辑器工作流",
      note: "适合从轻量开发开始",
    },
    p6: {
      brief: "同一工作流中切换模型，为不同任务分配用量。",
      uses: ["模型切换", "用量分配"],
      billing: "月度 Token 套餐",
      access: "多模型工作流",
      note: "适合比较不同模型表现",
    },
  };

  function planModelTags(p) {
    return p.models
      .map((id) => {
        const m = models.find((m) => m.id === id);
        return `<a class="plan-model-tag model-tone-${m.brand.toLowerCase()}" href="#/model/${id}">${brandIcon(m.brand)}${esc(m.name)}</a>`;
      })
      .join("");
  }

  function planFilterRow(key, label, options) {
    return `<div class="plan-filter-row"><span>${label}</span><div>${["全部", ...options].map((v) => `<button data-action="plan-filter" data-key="${key}" data-value="${esc(v)}" class="${planFilters[key] === v ? "active" : ""}" aria-pressed="${planFilters[key] === v}">${v === "全部" ? "" : key === "brand" ? brandIcon(v) : key === "seller" ? (v === "Claude" ? brandIcon("Claude") : v === "ChatGPT" ? brandIcon("GPT") : icon("layers")) : key === "type" ? icon(v === "Coding Plan" ? "calculator" : v === "Token Plan" ? "database" : "user") : ""}${esc(v)}</button>`).join("")}</div></div>`;
  }

  function codingPlans() {
    const list = planExamples.filter(
      (p) =>
        (planFilters.seller === "全部" || p.seller === planFilters.seller) &&
        (planFilters.type === "全部" || p.type === planFilters.type) &&
        (planFilters.brand === "全部" ||
          p.models.some(
            (id) => models.find((m) => m.id === id).brand === planFilters.brand,
          )) &&
        (planFilters.model === "全部" ||
          p.models.includes(planFilters.model)) &&
        (planFilters.price === "全部" ||
          (planFilters.price === "under" ? p.price <= 30 : p.price > 30)),
    );
    const chosen = Object.entries(planFilters).filter(([, v]) => v !== "全部");
    return page(
      `<section class="plans-page"><section class="plan-recommend"><div><span class="atlas-eyebrow">FIND YOUR CODING PLAN</span><h2>找到适合你的编程套餐</h2><p>从支持模型、订阅方式与预算出发，比较你的选择。</p></div>${button("选购参考 " + icon("arrow"), "plan-guide", "", "btn primary")}</section><div class="plan-title"><h1>AI 编程套餐对比</h1><div><a class="btn light small" href="#/models">模型能力参考 ${icon("arrow")}</a>${button(icon("compare") + " 套餐对比" + (selectedPlans.length ? " (" + selectedPlans.length + ")" : ""), "plan-compare", "", "btn primary small")}</div></div><section class="plan-filters" aria-label="套餐筛选"><div class="plan-selection"><span>已选择</span><div>${chosen.length ? chosen.map(([k, v]) => `<button data-action="plan-filter" data-key="${k}" data-value="全部">${esc(k === "model" ? models.find((m) => m.id === v)?.name : k === "price" ? (v === "under" ? "$30 及以下" : "$30 以上") : v)} ×</button>`).join("") : "<small>暂无筛选条件</small>"}</div>${button("清空全部", "plan-reset", "", "text-link")}</div>${planFilterRow("seller", "售卖厂商", [...new Set(planExamples.map((p) => p.seller))])}${planFilterRow("type", "套餐类型", ["Coding Plan", "Token Plan", "官方订阅"])}${planFilterRow("brand", "模型厂商", ["GPT", "Claude", "Gemini", "DeepSeek"])}<div class="plan-filter-row"><span>模型</span><div>${["全部", ...models.map((m) => m.id)].map((id) => `<button data-action="plan-filter" data-key="model" data-value="${id}" class="${planFilters.model === id ? "active" : ""}" aria-pressed="${planFilters.model === id}">${id === "全部" ? "全部" : brandIcon(models.find((m) => m.id === id).brand) + esc(models.find((m) => m.id === id).name.split(" · ")[0])}</button>`).join("")}</div></div><div class="plan-filter-row"><span>月度预算</span><div><select id="plan-price" aria-label="月度预算">${[
        ["全部", "全部价格"],
        ["under", "$30 及以下"],
        ["over", "$30 以上"],
      ]
        .map(
          ([v, t]) =>
            `<option value="${v}" ${planFilters.price === v ? "selected" : ""}>${t}</option>`,
        )
        .join(
          "",
        )}</select><small>USD / 月</small></div></div></section><div class="atlas-results"><span>找到 <b>${list.length}</b> 个示例套餐</span><span>以下名称、价格与权益仅用于展示套餐对比，非当前在售报价。</span></div>${list.length ? `<div class="atlas-table-scroll plan-table-wrap"><table class="plan-table"><thead><tr><th>售卖厂商 / 类型</th><th>套餐</th><th>示例价格</th><th>支持模型</th><th>适用场景</th><th>操作</th></tr></thead><tbody>${list.map((p) => `<tr class="plan-row ${selectedPlans.includes(p.id) ? "is-selected" : ""}" data-plan-type="${p.type}"><td><div class="plan-seller"><span class="plan-seller-mark model-tone-${p.brand.toLowerCase()}">${brandIcon(p.brand)}</span><div><strong>${p.seller}</strong><span class="plan-type-badge">${icon(p.type === "Coding Plan" ? "calculator" : p.type === "Token Plan" ? "database" : "user")}${p.type}</span></div></div></td><td><div class="plan-name-line"><strong>${p.name}</strong></div><p class="plan-brief">${planEditorial[p.id].brief}</p></td><td><strong class="plan-price"><span class="plan-currency">$</span>${p.price}<small> / 月</small></strong><span class="plan-price-caption">${planEditorial[p.id].billing}</span></td><td><div class="atlas-tags">${planModelTags(p)}</div><span class="plan-model-count">${p.models.length} 类模型生态</span><div class="plan-billing-note">${planEditorial[p.id].access}</div></td><td class="plan-quota"><div class="plan-scenario">${icon(p.price >= 100 ? "bolt" : p.models.length > 1 ? "layers" : "book")}<span>${p.quota}</span></div><div class="plan-use-tags">${planEditorial[p.id].uses.map((t) => `<span>${t}</span>`).join("")}</div></td><td><div class="plan-actions">${button("查看详情", "plan-detail", p.id, "plan-detail-btn")}${button(selectedPlans.includes(p.id) ? "已选对比" : "加入对比", "plan-pick", p.id, selectedPlans.includes(p.id) ? "plan-pick active" : "plan-pick")}</div></td></tr>`).join("")}</tbody></table></div>` : empty("没有符合条件的套餐", "调整筛选条件，查看其他选择。", "#/coding-plans", "返回套餐对比")}</section>`,
    );
  }

  const { snapshotPrices, snapshotResults } = pricingComparison({
    rows: window.KUGNI_PRICING_ROWS,
    modelCatalog: window.KUGNI_PRICING_MODELS,
    modelAliases: window.KUGNI_PRICING_ALIASES,
    sites,
    view: window.view,
    query: window.KUGNI_ROUTER.hash.split("?")[1] || "",
    locale: window.KUGNI_LOCALE,
    icon,
    brandIcon,
    logo,
    esc,
    page,
  });

  function workspaceContext() {
    return {
      sites,
      state,
      history: checkHistory,
      source: sourceMeta,
      brands: brandOptions,
      esc,
      icon,
      brandIcon,
      logo,
      saveBtn,
      compareBtn,
      paymentIcons,
      publicRates,
      fmtLatency,
      dilutionLabel,
      descriptionMarkup,
      button,
      toast,
    };
  }

  function checkHistoryPage() {
    return page(
      window.KUGNI_WORKSPACE.history(workspaceContext()) +
        window.KUGNI_TOOL_REPORTS.historyPanel(),
    );
  }

  function check() {
    return page(window.KUGNI_WORKSPACE.check(workspaceContext(), params()));
  }

  function compare() {
    return page(window.KUGNI_WORKSPACE.compare(workspaceContext()));
  }

  function saved() {
    return page(window.KUGNI_WORKSPACE.saved(workspaceContext()));
  }

  const field = (
    title,
    name,
    placeholder = "",
    type = "text",
    required = true,
  ) =>
    `<label class="field"><span>${title}${required ? ' <b class="required">*</b>' : ""}</span><input type="${type}" name="${name}" placeholder="${placeholder}" ${required ? "required" : ""} maxlength="200"></label>`;

  function submitPage() {
    return window.KUGNI_SUBMISSION.page(accountContext());
  }

  function account() {
    return window.KUGNI_ACCOUNT.routes(accountContext()).account();
  }

  function params() {
    return new URLSearchParams(window.KUGNI_ROUTER.hash.split("?")[1] || "");
  }

  let routeKey = "";

  let detailScrollFrame = 0;
  Object.assign(planFilters, window.view.planFilters || {});
  state.brand = window.view.brand || "全部";
  selectedPlans = window.view.selectedPlans || [];
  for (const p of planExamples)
    planEditorial[p.id] ||= {
      brief: p.description || "查看服务商发布的套餐资料",
      billing: p.billing || "以服务商说明为准",
      access: p.access || "详见服务商文档",
      uses: [],
      note: "以实际发布信息为准",
    };
  return {
    header,
    footer,
    tray,
    home,
    detail,
    modelsPage,
    modelDetail,
    modelProviders,
    codingPlans,
    snapshotPrices,
    snapshotResults,
    sourceModelTable,
    check,
    checkHistoryPage,
    compare,
    saved,
    submitPage,
    account,
    accountContext,
    workspaceContext,
    page,
    icon,
    brandIcon,
    empty,
    params,
    esc,
    siteTable,
  };
}
