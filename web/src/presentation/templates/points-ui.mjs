import { sourceDate } from "./station-source-ui.mjs";
import { rewardCard } from "../reward-card.mjs";
// Approved prototype presentation. API actions live in public-controller.tsx.
export default function create(window) {
  let ctx,
    tab = window.view.pointsTab || "tasks",
    recordFilter = window.view.recordFilter || "all",
    taskFilter = window.view.taskFilter || "all";

  const day = () =>
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

  const paths = {
    calendar:
      '<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M8 3v5m8-5v5M4 11h16m-11 5 2 2 4-4"/>',
    monitor:
      '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4m-5-11h3l2-3 2 6 2-3h2"/>',
    gift: '<rect x="3" y="8" width="18" height="4" rx="2"/><path d="M5 12v9h14v-9M12 8v13m0-13H8a3 3 0 1 1 4-3Zm0 0h4a3 3 0 1 0-4-3Z"/>',
    chat: '<path d="M4 4h16v13H9l-5 4Z"/><path d="M8 8h8m-8 4h5"/>',
    link: '<path d="m10 8 3-3a5 5 0 0 1 7 7l-3 3m-3 1-3 3a5 5 0 0 1-7-7l3-3m2 6 6-6"/>',
    document: '<path d="M5 3h10l4 4v14H5Zm10 0v5h4M8 12h8m-8 4h6"/>',
    user: '<circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    saved: '<path d="M6 3h12v19l-6-4-6 4Z"/>',
    coin: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 8v8m-3-6h5a1.5 1.5 0 0 1 0 3h-4m0 0h4a1.5 1.5 0 0 1 0 3h-5"/>',
    arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
  };

  const icon = (name) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.gift}</svg>`;

  const esc = (value) => ctx.esc(value),
    n = (value) => Number(value).toLocaleString("zh-CN");

  function data() {
    return (
      window.member.points || {
        balance: 0,
        records: [],
        tasks: [],
        rewards: [],
        lastCheckin: "",
        proof: {},
      }
    );
  }

  function bind(c) {
    ctx = c;
  }

  const taskIcons = {
    checkin: "calendar",
    "daily-check": "monitor",
    "browse-benefits": "gift",
    review: "chat",
    invite: "link",
    contribute: "document",
    profile: "user",
    "first-check": "monitor",
    "first-saved": "saved",
  };
  const tasks = (window.member.points?.tasks || window.pointRules || []).map(
    (t) => ({
      ...t,
      title: t.name,
      icon: taskIcons[t.id] || "coin",
      daily: t.group === "daily",
      href: t.href || "#/account/points",
    }),
  );

  const rewards =
    (window.member.points?.rewards || window.rewards || [])
      ?.filter((r) => r.status === "启用")
      .map((r) => ({
        ...r,
        title: r.name,
        brand: r.brand || "",
        description: r.description || "",
        unit: "积分权益",
      })) || [];

  function taskStatus(t, d) {
    return (
      window.member.points?.tasks?.find((x) => x.id === t.id)?.status || "go"
    );
  }

  const groupLabels = { daily: "日常", basic: "基础", advanced: "进阶" };

  function taskRow(t, d) {
    const status = taskStatus(t, d);
    let action;
    if (status === "done")
      action = `<span class="points-task-state is-done">${icon("check")}已完成</span>`;
    else if (status === "coming")
      action = '<span class="points-task-state">敬请期待</span>';
    else if (!ctx.state.user)
      action = '<a class="points-task-button" href="#/login">去登录</a>';
    else if (status === "claim")
      action = `<button type="button" class="points-task-button" ${t.id === "checkin" ? 'data-member-action="checkin"' : `data-points-claim="${t.id}"`}>${t.id === "checkin" ? "去签到" : "领取积分"}</button>`;
    else
      action = `<a class="points-task-button" href="${t.href}">${status === "verify" ? (t.id === "review" ? "去点评" : t.id === "invite" ? "去邀请" : "去提交") : "去完成"}</a>`;
    return `<article class="points-task" data-points-task="${t.id}"><div class="points-task-main"><span class="points-task-icon tone-${t.group}">${icon(t.icon)}</span><div class="points-task-copy"><h3>${t.title}<span class="points-mobile-type">${groupLabels[t.group]}任务</span></h3><p>${t.description}</p></div></div><span class="points-task-type">${groupLabels[t.group]}任务</span><span class="points-task-reward">+${t.points}<small>积分</small></span><div class="points-task-action">${action}</div></article>`;
  }

  function taskPanel(d) {
    const filters = [
        ["all", "全部任务"],
        ["daily", "日常"],
        ["basic", "基础"],
        ["advanced", "进阶"],
      ],
      rows = tasks.filter(
        (t) => taskFilter === "all" || t.group === taskFilter,
      );
    return `<div class="points-board-heading"><h2>赚取积分 <span>从小小的参与开始</span></h2><div class="points-task-filters" role="group" aria-label="任务类型">${filters.map(([id, label]) => `<button type="button" data-points-task-filter="${id}" aria-pressed="${taskFilter === id}">${label}<span>${tasks.filter((t) => id === "all" || t.group === id).length}</span></button>`).join("")}</div></div><div class="points-task-table"><div class="points-task-table-head" aria-hidden="true"><span>任务</span><span>类型</span><span>奖励</span><span>操作</span></div><div class="points-task-list">${rows.map((t) => taskRow(t, d)).join("")}</div></div><p class="points-reset-note">${icon("clock")}日常任务每天 00:00 更新 · 进阶任务核验后发放奖励</p>`;
  }

  function exchangePanel(d) {
    return `<header class="points-panel-heading"><div><h2>把积分，换成新的体验。</h2><p>选择一份权益，查看兑换条件与所需积分。</p></div><span>限兑次数与库存以各权益配置为准</span></header><div class="points-reward-grid">${rewards
      .map((r) => {
        const previous = (window.member.points?.redemptions || []).filter(
          (x) => x.rewardId === r.id && x.status !== "已取消",
        );
        const used =
            previous.filter((x) => x.day === day()).length >=
              Number(r.dailyLimit || 1) ||
            (Number(r.perUserLimit) > 0 &&
              previous.length >= Number(r.perUserLimit)),
          afford = d.balance >= r.cost,
          available = r.available ?? Number(r.stock) > 0;
        return rewardCard(r, {
          disabled: !!ctx.state.user && (!afford || !available || used),
          label: !ctx.state.user
            ? "登录兑换"
            : used
              ? "已达限兑次数"
              : r.expired
                ? "已结束"
                : !available
                  ? "暂时售罄"
                  : afford
                    ? "立即兑换"
                    : "积分不足",
        });
      })
      .join(
        "",
      )}</div>${(window.member.points?.redemptions || []).length ? `<section class="points-recent"><header><h2>我的兑换权益</h2></header>${window.member.points.redemptions.map(delivery).join("")}</section>` : ""}`;
  }

  function delivery(r) {
    const codes = r.codes || [];
    let url = "";
    if (
      typeof r.redemptionUrl === "string" &&
      !/[\\\s]/.test(r.redemptionUrl)
    ) {
      if (
        /^\/(?!\/)/.test(r.redemptionUrl) ||
        /^https?:\/\//.test(r.redemptionUrl)
      )
        url = r.redemptionUrl;
    }
    return `<details class="points-delivery"><summary><strong>${esc(r.name)}</strong><span>${esc(r.status)}</span></summary>${codes.length ? `<div class="points-delivery-codes">${codes.map((item, index) => `<div class="points-delivery-code"><div><span>兑换码 ${index + 1}</span><button type="button" class="member-button member-secondary" data-member-action="copy-reward-code" data-redemption-id="${esc(r.id)}" data-code-index="${index}">复制</button></div><code translate="no">${esc(item.value)}</code>${item.expires ? `<small>有效期至 ${esc(item.expires)}</small>` : ""}</div>`).join("")}${codes.length > 1 ? `<button type="button" class="member-button member-secondary" data-member-action="copy-reward-code" data-redemption-id="${esc(r.id)}" data-code-index="all">复制全部兑换码</button>` : ""}</div>` : `<p>${esc(r.fulfillment || "平台处理中，发放后会在这里显示权益。")}</p>`}${r.instructions ? `<p class="points-delivery-instructions">${esc(r.instructions)}</p>` : ""}${url ? `<a class="member-button member-secondary" href="${esc(url)}" target="_blank" rel="noopener noreferrer">前往使用 ↗</a>` : ""}${!codes.length && r.expires ? `<small>有效期至 ${esc(r.expires)}</small>` : ""}</details>`;
  }

  function recordsPanel(d) {
    const rows = d.records
      .slice()
      .filter(
        (r) =>
          recordFilter === "all" ||
          (recordFilter === "earned" ? r.amount >= 0 : r.amount < 0),
      );
    return `<div class="points-record-controls"><div class="points-record-filters" role="group" aria-label="积分明细筛选">${[
      ["all", "全部记录"],
      ["earned", "获得积分"],
      ["spent", "消耗积分"],
    ]
      .map(
        ([id, label]) =>
          `<button type="button" data-points-filter="${id}" aria-pressed="${recordFilter === id}">${label}</button>`,
      )
      .join(
        "",
      )}</div><span>${rows.length} 条记录</span></div><div class="points-record-list">${rows.length ? rows.map((r) => `<article><span class="points-record-icon ${r.amount < 0 ? "is-spent" : ""}">${icon(r.amount < 0 ? "gift" : "coin")}</span><div><strong>${esc(r.title)}</strong><p>${esc(r.detail)}</p><time datetime="${esc(String(r.date).replace(" ", "T"))}">${esc(sourceDate(r.date))}</time></div><b class="${r.amount < 0 ? "is-spent" : ""}">${r.amount > 0 ? "+" : ""}${n(r.amount)}</b><time>${esc(sourceDate(r.date))}</time></article>`).join("") : '<div class="points-empty">' + icon("document") + "<h3>还没有这类积分记录</h3><p>完成任务或兑换权益后，记录会显示在这里。</p></div>"}</div>`;
  }

  function overview(d, logged) {
    const daily = tasks.filter((t) => t.daily),
      completed = logged
        ? (d.summary?.dailyCompleted ??
          daily.filter((t) => taskStatus(t, d) === "done").length)
        : 0,
      earned = logged
        ? (d.summary?.todayEarned ??
          d.records
            .filter((r) => r.amount > 0 && sourceDate(r.date).startsWith(day()))
            .reduce((sum, r) => sum + r.amount, 0))
        : 0;
    return `<section class="points-summary" aria-label="积分概览"><div class="points-wallet"><span class="points-wallet-mark">${icon("coin")}</span><div><span class="points-summary-label">可用积分</span><div class="points-wallet-value"><strong data-points-balance>${logged ? n(d.balance) : "—"}</strong><small>积分</small></div></div></div><div class="points-today"><div class="points-today-heading"><span class="points-summary-label">今日任务</span><strong class="points-progress">${completed}<small> / ${daily.length}</small></strong></div><div class="points-progress-track" role="progressbar" aria-label="今日任务完成进度" aria-valuemin="0" aria-valuemax="${daily.length}" aria-valuenow="${completed}">${daily.map((_, i) => `<span class="${i < completed ? "is-complete" : ""}"></span>`).join("")}</div><span class="points-today-earned">今日获得 <b>+${n(earned)}</b> 积分</span></div><button type="button" class="points-exchange-link" data-points-tab="exchange"><span class="points-exchange-icon">${icon("gift")}</span><span><strong>发现积分好礼</strong><small>20 积分起，兑换更多体验</small></span>${icon("arrow")}</button></section>`;
  }

  function page(c) {
    bind(c);
    const d = data(),
      logged = Boolean(c.state.user);
    return `<div class="container points-page"><nav class="points-breadcrumb" aria-label="当前位置"><a href="#/account">个人中心</a><span>/</span><span>积分中心</span></nav><header class="points-heading"><div><h1>积分中心</h1><p>每一点积累，都能换来新的发现。</p></div><button type="button" class="points-rules-link" data-points-rules>${icon("info")}积分规则</button></header>${overview(d, logged)}<div class="points-navigation"><div class="points-tabs" role="tablist" aria-label="积分中心">${[
      ["tasks", "赚取积分", "calendar"],
      ["exchange", "兑换好礼", "gift"],
      ["records", "收支明细", "document"],
    ]
      .map(
        ([id, label, glyph]) =>
          `<button type="button" id="points-tab-${id}" role="tab" aria-controls="points-panel" aria-selected="${tab === id}" tabindex="${tab === id ? 0 : -1}" data-points-tab="${id}">${icon(glyph)}${label}</button>`,
      )
      .join(
        "",
      )}</div><span>探索 · 参与 · 收获</span></div><section id="points-panel" class="points-panel" role="tabpanel" aria-labelledby="points-tab-${tab}">${!logged ? `<div class="points-guest">${icon("user")}<span>登录后领取任务积分，查看你的兑换与明细。</span><a href="#/login">去登录 ${icon("arrow")}</a></div>` : ""}${tab === "tasks" ? taskPanel(d) : tab === "exchange" ? exchangePanel(d) : logged ? recordsPanel(d) : '<div class="points-empty"><h3>登录后查看积分记录</h3><p>你的每一笔获得与消耗，都会记录在这里。</p></div>'}</section><p class="points-local-note">${icon("info")}任务与积分以账户记录为准。自动发码权益在兑换成功后即可查看；人工发放权益可查看后台处理进度。</p></div>`;
  }

  window.KUGNI_POINTS = { page, data, bind };
  return window.KUGNI_POINTS;
}
