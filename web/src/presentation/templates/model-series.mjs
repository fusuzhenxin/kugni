import { modelBrand } from "../model-catalog.mjs";
import { rankingFor } from "../station-ranking.mjs";

// A family has no single context window, capability set or token price.
// Only counted source records and reviewed tests belong in this overview.
export function modelSeriesOverview({ model, stations, catalog = [], locale, esc, brandIcon }) {
  const en = locale === "en";
  const t = (zh, english) => en ? english : zh;
  const records = catalog.filter(r => modelBrand(r.modelId)?.key === model.brand)
    .sort((a, b) => String(b.model?.releaseDate || "").localeCompare(String(a.model?.releaseDate || "")) || String(a.modelId).localeCompare(String(b.modelId)));
  const metrics = stations.map(s => rankingFor(s, model.brand));
  const reports = metrics.reduce((sum, r) => sum + (r.reportCount || 0), 0);
  const tested = metrics.filter(r => r.reportCount > 0).length;
  const updated = metrics.map(r => r.updatedAt).filter(Boolean).sort().at(-1);
  const publisher = model.brand === "GPT" ? "OpenAI" : model.brand === "Claude" ? "Anthropic" : model.brand === "Gemini" ? "Google" : model.brand;
  const provider = records[0]?.model?.organization?.organizationId;
  const more = "/models/" + (provider ? "?provider=" + encodeURIComponent(provider) : "?q=" + encodeURIComponent(model.brand));
  return `<section class="atlas-page atlas-detail model-series" data-model-series="${esc(model.brand)}">
    <div class="breadcrumbs"><a href="/models/">${t("模型大全", "Model directory")}</a><span> / ${esc(model.name)}</span></div>
    <div class="atlas-detail-heading"><div>${brandIcon(model.brand, "model-detail-icon")}<div><span class="atlas-eyebrow">${t("模型系列", "MODEL FAMILY")}</span><h1>${esc(model.name)}</h1><span>${esc(publisher)}</span></div></div><a class="btn light small" href="/models/">${t("查看具体型号", "Browse model versions")}</a></div>
    <p class="atlas-description">${esc(model.desc)}</p>
    <div class="atlas-facts series-facts">${[
      [t("收录服务商", "Listed providers"), stations.length],
      [t("当前可比较型号", "Current comparable models"), records.length],
      [t("近30天公开实测", "Reviewed tests · 30 days"), reports],
      [t("实测覆盖站点", "Tested providers"), tested],
    ].map(([label, value]) => `<div><span>${label}</span><strong>${value}</strong></div>`).join("")}</div>
    <p class="atlas-footnote series-note">${t("系列页汇总模型生态，不使用统一价格或参数。上下文、能力和官方参考价请按具体型号查看；服务商标签不代表支持该系列的全部型号。", "This page summarizes a model family, which has no single price or specification. Check each version for context, capabilities and reference pricing. A provider's family tag does not imply support for every model.")}${updated ? " " + t("最近实测：", "Latest test: ") + esc(new Date(updated + (/[Z+]|-\d\d:\d\d$/.test(updated.slice(10)) ? "" : "Z")).toLocaleString(en ? "en-GB" : "zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })) + " (UTC+8)" : ""}</p>
    <section class="series-models" aria-label="${t("具体型号", "Model versions")}"><div class="series-models-heading"><h2>${t("按具体型号查看", "Explore model versions")}</h2><a class="text-link" href="${esc(more)}">${t("查看全部型号", "View all models")} →</a></div>${records.length ? `<div class="series-model-links">${records.slice(0, 8).map(r => `<a href="/models/${esc(r.slug)}/"><span>${esc(r.name)}</span><code>${esc(r.modelId)}</code><span aria-hidden="true">↗</span></a>`).join("")}</div>` : `<p class="atlas-footnote">${t("暂未收录可比较的具体型号，不推测价格或规格。", "No comparable versions have been listed yet. Prices and specifications are not inferred.")}</p>`}</section>`;
}
