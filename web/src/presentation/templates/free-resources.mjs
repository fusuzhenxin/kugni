import { catalogIcon } from "./catalog-detail.mjs";
import { sourceDate } from "./station-source-ui.mjs";
import { resourcePages } from "../free-resource-content.mjs";

const categories = {
  每日福利: "Daily offers",
  每月福利: "Monthly offers",
  新人福利: "Signup offers",
  学生与教育: "Students & education",
  "免费 API": "Free APIs",
  免费试用: "Free trials",
  开发与工具: "Developer tools",
  其他免费资源: "Other free resources",
};
const safeUrl = (value) => {
  try {
    const u = new URL(value);
    return ["http:", "https:"].includes(u.protocol) &&
      !u.username &&
      !u.password
      ? value
      : "";
  } catch {
    return "";
  }
};

export function freeResourcePage(payload, view, ui) {
  const info = resourcePages[payload.path];
  if (!info) return "";
  const { esc, brandIcon } = ui,
    en = payload.locale === "en",
    t = (zh, english) => (en ? english : zh);
  const link = (path) => (en ? "/en" : "") + path + "/";
  const params = new URLSearchParams(payload.query || "");
  const filters = {
    query: params.get("q") || "",
    category: params.get("category") || "all",
    status: "active",
    page: 1,
    ...(view.freeResourceFilters || {}),
  };
  const all = payload.freeResources?.items || [];
  const counts = new Map();
  const base = all.filter(
    (r) =>
      filters.status === "all" ||
      (filters.status === "ended"
        ? r.status === "已结束"
        : r.status !== "已结束"),
  );
  base.forEach((r) =>
    counts.set(r.resourceCategory, (counts.get(r.resourceCategory) || 0) + 1),
  );
  const search = filters.query.trim().toLowerCase();
  const matching = base.filter(
    (r) =>
      (filters.category === "all" || r.resourceCategory === filters.category) &&
      (!search ||
        [r.name, r.vendor, r.benefit, r.summary, r.eligibility, r.code].some(
          (v) =>
            String(v || "")
              .toLowerCase()
              .includes(search),
        )),
  );
  const pages = Math.max(1, Math.ceil(matching.length / 20));
  const current = Math.max(1, Math.min(pages, Number(filters.page) || 1));
  const rows = matching.slice((current - 1) * 20, current * 20);
  const glyph = (key) => catalogIcon(key);
  const categoryLabel = (name) =>
    en ? categories[name] || ui.prose(name) : esc(name);
  const cut = (value) =>
    esc(value || t("来源未说明", "Not specified by source"));
  const brand = (r) => {
    if (
      /^\/uploads\/(?:free-resources\/)?[a-f0-9]{32,64}\.(?:webp|png|jpg|jpeg|gif|ico|svg)$/.test(
        r.image || "",
      )
    ) {
      return `<span class="fr-brand-image"><span aria-hidden="true">${esc(
        String(r.vendor || r.name)
          .slice(0, 1)
          .toUpperCase(),
      )}</span><img src="${esc(r.image)}" alt="${esc(r.vendor || r.name)}" width="30" height="30" loading="lazy" decoding="async" data-resource-image></span>`;
    }
    const known = brandIcon(r.vendor || r.name);
    return known && !known.includes("<svg")
      ? known
      : `<span class="fr-brand-letter" aria-hidden="true">${esc(
          String(r.vendor || r.name)
            .slice(0, 1)
            .toUpperCase(),
        )}</span>`;
  };
  const row = (r) => {
    const target = safeUrl(r.url),
      source = safeUrl(r.sourceUrl),
      official = safeUrl(r.officialSourceUrl);
    const ended = r.status === "已结束";
    return `<tr class="fr-row ${ended ? "is-ended" : ""}"><td class="fr-identity"><div class="fr-platform">${brand(r)}<div><h2>${cut(r.name)}</h2><span>${cut(r.vendor || t("公开活动", "Public offer"))}<i>·</i>${categoryLabel(r.resourceCategory)}</span></div></div></td><td class="fr-benefit"><p class="fr-clamp" title="${esc(r.benefit || "")}">${cut(r.benefit)}</p><details class="fr-rules"><summary>${t("完整规则", "Full terms")}${glyph("down")}</summary><div><p>${cut(r.summary || r.benefit)}</p><dl><div><dt>${t("免费内容", "Free benefit")}</dt><dd>${cut(r.benefit)}</dd></div><div><dt>${t("领取条件", "Requirements")}</dt><dd>${cut(r.eligibility)}</dd></div><div><dt>${t("有效期与限制", "Validity & limits")}</dt><dd>${cut(r.validity)}</dd></div></dl><div class="fr-source-links">${source ? `<a href="${esc(source)}" target="_blank" rel="noopener noreferrer nofollow">${t("收录来源", "Catalog source")} ↗</a>` : ""}${official ? `<a href="${esc(official)}" target="_blank" rel="noopener noreferrer nofollow">${t("官方说明", "Official terms")} ↗</a>` : ""}<span>${t("采集于", "Collected")} ${esc(sourceDate(r.collectedAt || r.updated))}</span></div></div></details>${info.kind === "redeem-codes" && r.code ? `<div class="fr-public-code"><code>${esc(r.code)}</code><button type="button" data-action="free-resource-copy" data-value="${esc(r.code)}" ${ended ? "disabled" : ""}>${t("复制", "Copy")}</button></div>` : ""}</td><td class="fr-conditions"><p class="fr-clamp" title="${esc(r.eligibility || "")}">${cut(r.eligibility)}</p><span class="fr-region">${r.region === "cn" ? t("国内平台", "China-based") : r.region === "global" ? t("海外平台", "International") : t("适用地区以官方为准", "Check regional availability")}</span></td><td class="fr-dates"><span class="fr-state ${ended ? "ended" : ""}">${ended ? t("已结束", "Ended") : r.expires ? t("截止 ", "Until ") + esc(r.expires) : t("截止时间未说明", "No stated deadline")}</span><small>${t("资料更新", "Source updated")}<time>${esc(String(r.sourceUpdatedAt || r.updated || "").slice(0, 10)) || "—"}</time></small></td><td class="fr-actions">${target ? `<a class="${ended ? "fr-ended-link" : "fr-claim"}" href="${esc(target)}" target="_blank" rel="noopener noreferrer nofollow">${ended ? t("核对活动", "View activity") : info.kind === "giveaways" ? t("前往参与", "Enter giveaway") : info.kind === "redeem-codes" ? t("前往兑换", "Redeem") : t("前往领取", "Claim offer")}${glyph("arrow")}</a>` : ""}</td></tr>`;
  };
  const pageButtons = [
    ...new Set([1, current - 1, current, current + 1, pages]),
  ]
    .filter((n) => n > 0 && n <= pages)
    .sort((a, b) => a - b);
  return `<section class="container page fr-page"><header class="fr-heading"><div><span class="fr-eyebrow">${t("免费资源", "Free resources")}</span><h1>${en ? info.englishName : info.name}<span>${all.length} ${t("条收录", "listed")}</span></h1><p>${en ? info.englishDescription : info.description}</p></div><label class="fr-search">${glyph("search")}<input id="free-resource-search" value="${esc(filters.query)}" placeholder="${t("搜索平台、权益或领取条件", "Search platforms, offers or terms")}" aria-label="${t("搜索免费资源", "Search free resources")}"></label></header><nav class="fr-types" aria-label="${t("免费资源入口", "Free resource sections")}">${Object.entries(
    resourcePages,
  )
    .map(
      ([path, page]) =>
        `<a class="${page.kind === info.kind ? "active" : ""}" href="${link(path)}" ${page.kind === info.kind ? 'aria-current="page"' : ""}>${glyph(page.icon)}${en ? page.englishName : page.name}</a>`,
    )
    .join(
      "",
    )}</nav><div class="fr-toolbar"><div class="fr-categories" aria-label="${t("资源分类", "Resource categories")}"><button type="button" data-action="free-resource-category" data-value="all" class="${filters.category === "all" ? "active" : ""}" aria-pressed="${filters.category === "all"}">${t("全部", "All")}<small>${base.length}</small></button>${Object.keys(
    categories,
  )
    .filter((c) => counts.has(c))
    .map(
      (c) =>
        `<button type="button" data-action="free-resource-category" data-value="${esc(c)}" class="${filters.category === c ? "active" : ""}" aria-pressed="${filters.category === c}">${categoryLabel(c)}<small>${counts.get(c)}</small></button>`,
    )
    .join(
      "",
    )}</div><label class="fr-status-select"><span class="fr-sr-only">${t("筛选活动状态", "Filter activity status")}</span><select id="free-resource-status" aria-label="${t("筛选活动状态", "Filter activity status")}">${[
    ["active", t("未结束活动", "Current activities")],
    ["ended", t("已结束活动", "Ended activities")],
    ["all", t("全部状态", "All statuses")],
  ]
    .map(
      ([v, label]) =>
        `<option value="${v}" ${v === filters.status ? "selected" : ""}>${label}</option>`,
    )
    .join(
      "",
    )}</select>${glyph("down")}</label></div><div class="fr-result-info" role="status"><span>${t("找到", "Found")} <b>${matching.length}</b> ${t("条资源", "resources")}</span><span>${t("每页20条，展开查看完整领取规则", "20 per page; expand an offer for full terms")}</span></div>${rows.length ? `<div class="fr-table-wrap"><table class="fr-table"><thead><tr>${[t("平台 / 活动", "Platform / activity"), t("免费内容与领取方式", "Free benefit & claim details"), t("适用条件", "Requirements"), t("有效期 / 更新时间", "Validity / updated"), t("官方入口", "Official link")].map((label) => `<th>${label}</th>`).join("")}</tr></thead><tbody>${rows.map(row).join("")}</tbody></table></div>` : `<div class="fr-empty">${glyph(info.icon)}<h2>${all.length ? t("没有匹配的资源", "No matching resources") : t("暂未发布活动", "No published activities yet")}</h2><p>${all.length ? t("换个关键词、分类或活动状态试试。", "Try another keyword, category or activity status.") : t("有可核实的活动后会在这里更新，暂不展示示例或虚构内容。", "Verified public activities will appear here. No sample or fictional entries are shown.")}</p>${all.length ? `<button type="button" data-action="free-resource-reset">${t("重置筛选", "Reset filters")}</button>` : ""}</div>`}${pages > 1 ? `<nav class="fr-pagination" aria-label="${t("资源分页", "Resource pagination")}"><span>${current} / ${pages}</span><div><button data-action="free-resource-page" data-value="${current - 1}" ${current === 1 ? "disabled" : ""}>${t("上一页", "Previous")}</button>${pageButtons.map((n, i) => `${i && n - pageButtons[i - 1] > 1 ? "<span>…</span>" : ""}<button data-action="free-resource-page" data-value="${n}" ${current === n ? 'class="active" aria-current="page"' : ""}>${n}</button>`).join("")}<button data-action="free-resource-page" data-value="${current + 1}" ${current === pages ? "disabled" : ""}>${t("下一页", "Next")}</button></div></nav>` : ""}<footer class="fr-note">${glyph("info")}<p>${t("本页整理公开免费权益，不代领、不要求提供 API Key。采集时间不等于官方核验时间；额度、地区限制与是否仍可领取，请以官方页面为准。仅付费折扣不列为免费资源。", "This catalog lists public free benefits without claiming them for you or asking for API keys. Collection does not verify current availability. Check official quotas, regional terms and eligibility. Paid-only discounts are excluded.")}</p></footer></section>`;
}
