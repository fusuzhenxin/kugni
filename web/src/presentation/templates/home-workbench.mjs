import {
  modelBrand,
  modelBrandIcon,
  renderModelField,
} from "../model-catalog.mjs";
import { rankingFor } from "../station-ranking.mjs";

const identity = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[._]/g, "-");
export const stationModelFamilies = ["GPT", "Claude", "Gemini", "DeepSeek", "Grok", "Qwen"];
const featuredIds = [
  "gpt-6.2-astra",
  "claude-fable-5-2",
  "gemini-4-carbon",
  "deepseek-v4.1-flash",
].map(identity);
const featuredNames = [
  "GPT 6.2 Astra",
  "Claude Fable 5.2",
  "Gemini 4 Carbon",
  "DeepSeek V4.1 Flash",
];

export function stationSupportsModel(station, model) {
  if (model === "全部") return true;
  const target = identity(model);
  return (
    [...station.models, ...(station.catalogModelIds || [])].some(
      (id) => identity(id) === target,
    ) || rankingFor(station, model).reportCount > 0
  );
}

export function stationModelName(model) {
  if (stationModelFamilies.includes(model)) return modelBrand(model)?.label || model;
  const index = featuredIds.indexOf(identity(model));
  return index < 0 ? model : featuredNames[index];
}

export function homeSearchTerm(value, choices) {
  const search = value.trim();
  const candidate = choices.find(
    ({ id }) =>
      identity(id) === identity(search) ||
      stationModelName(id).toLowerCase() === search.toLowerCase(),
  );
  return candidate
    ? { model: candidate.id, query: "" }
    : { model: "全部", query: search };
}

function featuredModels(choices, sites) {
  return featuredIds.flatMap((preferred, index) => {
    const candidates = choices.filter(({ brand }) => brand === stationModelFamilies[index]);
    const count = (model) =>
      sites.filter((station) => stationSupportsModel(station, model.id)).length;
    const configured = candidates.find(
      (choice) => identity(choice.id) === preferred,
    );
    const available = candidates.find((choice) => count(choice) > 0);
    const model =
      configured && count(configured)
        ? configured
        : available || configured || candidates[0];
    return model
      ? [{ ...model, count: count(model), name: stationModelName(model.id) }]
      : [];
  });
}

export function homeWorkbench(window, { state, sites, esc, icon }) {
  const english = window.locale === "en";
  const copy = (zh, en) => (english ? en : zh);
  const activeTab = state.homeTab === "test" ? "test" : "find";
  const models = featuredModels(window.modelChoices, sites);
  const selected = state.model !== "全部";
  const searchValue = state.query || (selected ? stationModelName(state.model) : "");
  const stationLink = (model) => "/stations/?model=" + encodeURIComponent(model) + "#directory";
  const testModels = [models[1], models[0], ...models.slice(2)].filter(Boolean);
  const defaultModel = testModels[0]?.id || window.modelChoices[0]?.id || "";
  const tab = (id, label, name) =>
    '<button type="button" data-action="home-tab" data-value="' +
    id +
    '" aria-pressed="' +
    (activeTab === id) +
    '" aria-controls="home-' +
    id +
    '">' +
    icon(name) +
    " " +
    label +
    "</button>";
  const mark = (model) => modelBrandIcon(model, "brand-icon");
  const clear = searchValue
    ? '<button type="button" class="home-search-clear" data-action="home-clear" aria-label="' +
      copy("清除模型筛选", "Clear model filter") +
      '">×</button>'
    : "";
  const featured = models
    .map(
      ({ id, name, count }) =>
        '<a class="home-featured-item" href="' +
        stationLink(id) +
        '"><span class="home-featured-icon" data-brand="' +
        esc(modelBrand(id)?.file || "") +
        '">' +
        mark(id) +
        '</span><span class="home-choice-text"><strong>' +
        esc(name) +
        "</strong><small><b>" +
        count +
        "</b>" +
        copy(" 家服务商", count === 1 ? " provider" : " providers") +
        "</small></span></a>",
    )
    .join("");
  const options = testModels
    .map(
      ({ id, name }) =>
        '<button class="home-test-choice" type="button" data-action="home-test-choice" data-value="' +
        esc(id) +
        '" aria-pressed="' +
        (id === defaultModel) +
        '">' +
        mark(id) +
        '<span class="home-choice-text"><strong>' +
        esc(name) +
        "</strong><code>" +
        esc(id) +
        '</code></span><span class="home-choice-check">' +
        icon("check") +
        "</span></button>",
    )
    .join("");
  const familyLinks = stationModelFamilies
    .filter((family) =>
      sites.some((station) => station.models.includes(family)),
    )
    .map(
      (family) =>
        '<a href="' +
        stationLink(family) +
        '">' +
        mark(family) +
        " " +
        esc(stationModelName(family)) +
        "</a>",
    )
    .join("");
  return (
    '<section class="home-workbench" aria-label="' +
    copy("首页工具", "Homepage tools") +
    '">' +
    '<div class="home-workbench-head"><div class="home-workbench-tabs">' +
    tab("find", copy("找模型", "Find models"), "search") +
    tab("test", copy("接口检测", "API testing"), "activity") +
    '</div><a class="home-history" href="#/check/history">' +
    icon("clock") +
    " " +
    copy("检测历史", "Test history") +
    "</a></div>" +
    '<div id="home-find"' +
    (activeTab === "find" ? "" : " hidden") +
    ">" +
    '<form class="home-find-form" id="home-find-form" action="' +
    (english ? "/en/" : "/") +
    '"><div class="home-bench-input">' +
    icon("search") +
    '<input id="home-search-query" type="search" name="q" aria-label="' +
    copy("搜索模型或服务商", "Search models or providers") +
    '" placeholder="' +
    copy(
      "输入模型名称、模型 ID 或中转站",
      "Enter a model name, model ID, or provider",
    ) +
    '" value="' +
    esc(searchValue) +
    '">' +
    clear +
    '</div><button class="btn primary">' +
    copy("搜索", "Search") +
    " " +
    icon("arrow") +
    "</button></form>" +
    '<div class="home-model-families"><strong>' +
    copy("模型系列", "Model families") +
    "</strong>" +
    familyLinks +
    "</div>" +
    '<div class="home-featured"><div class="home-featured-head"><h2>' +
    copy("热门模型", "Popular models") +
    '</h2><a href="#/models">' +
    copy("模型大全", "Model directory") +
    ' ↗</a></div><div class="home-featured-list">' +
    featured +
    "</div></div>" +
    '</div><div id="home-test"' +
    (activeTab === "test" ? "" : " hidden") +
    ">" +
    '<form id="home-check-form" autocomplete="off"><div class="home-test-credentials">' +
    "<label><strong>" +
    copy("API 接口地址", "API endpoint") +
    '</strong><span class="home-bench-input">' +
    icon("globe") +
    '<input type="url" name="endpoint" id="home-endpoint" autocomplete="url" required placeholder="https://api.example.com/v1"></span></label>' +
    '<label><strong>API Key</strong><span class="home-bench-input">' +
    icon("key") +
    '<input type="password" name="key" id="home-api-key" autocomplete="new-password" required placeholder="sk-…"><button type="button" data-action="home-show-key">' +
    copy("显示", "Show") +
    "</button></span></label>" +
    '</div><div class="home-test-target"><strong>' +
    copy("目标模型", "Target model") +
    '</strong><div class="home-test-choices">' +
    options +
    '<div class="home-more-models" data-model-picker-anchor><button class="home-test-more" type="button" data-model-picker-trigger hidden><span data-home-more-label data-default-label="' +
    copy("更多模型", "More models") +
    '">' +
    copy("更多模型", "More models") +
    "</span>" +
    icon("chevron") +
    "</button>" +
    renderModelField(window.modelChoices, {
      id: "home-model",
      value: defaultModel,
      label: copy("目标模型", "Target model"),
      placeholder: copy("搜索或填写模型 ID", "Search or enter a model ID"),
    }) +
    '</div></div></div><div class="home-test-footer"><span>' +
    icon("shield") +
    " " +
    copy("建议使用专用测试 Key", "Use a dedicated test key") +
    '</span><button class="btn primary" type="submit">' +
    copy("开始检测", "Start test") +
    " " +
    icon("arrow") +
    "</button></div></form>" +
    "</div></section>"
  );
}
