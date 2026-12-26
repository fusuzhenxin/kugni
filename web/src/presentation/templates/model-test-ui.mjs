import { renderModelField } from "../model-catalog.mjs";
import bank from "../../../../shared/candy-questions.json" with { type: "json" };
import { initialChallenges, parseNumbers } from "../fingerprint-prompts.mjs";
import { getToolContent } from "../tool-content.mjs";
// Approved prototype presentation. API actions live in public-controller.tsx.
export default function create(window) {
  const document = window.document;
  const matchMedia = window.matchMedia;
  const location = window.location;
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

  const metadata = window.candyMetadata || {
    categories: bank.categories,
    total: bank.questions.length,
    categoryOrder: bank.questions.map((q) => q[0]),
    countChoices: [5, 10, 15, 20],
  };
  const {
    categories,
    total: questionTotal,
    categoryOrder,
    countChoices,
  } = metadata;
  const defaultCount = countChoices.includes(10) ? 10 : countChoices[0] || 0;

  const categoryDescriptions = [
    "识别直觉陷阱与题意差异",
    "处理比例、计算与数量变化",
    "找到同时满足条件的解",
    "从已知前提推导结论",
  ];

  const challenges = window.fingerprintChallenges || initialChallenges;
  const sampleLengths = challenges.map((item) => item.expected_count);
  const prompt = (i) => challenges[i].prompt;

  const fingerprintIcon =
    '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M8 12a8 8 0 0 1 16 0m-20 1a12 12 0 0 1 24 0M12 14a4 4 0 0 1 8 0c0 7-1 12-4 16M8 17c0 5-1 8-3 11m7-11c0 5-1 9-3 13m7-15c0 4 0 8-2 12m10-10c0 6-1 10-3 14m7-14c0 5 0 8-1 11"/></svg>';

  function toolNav(kind) {
    return `<nav class="test-tool-nav" aria-label="检测工具"><a href="#/check">检测首页</a><a href="#/check/history">检测记录</a><a href="#/check/candy" ${kind === "candy" ? 'aria-current="page"' : ""}>糖果测试</a><a href="#/check/fingerprint" ${kind === "fingerprint" ? 'aria-current="page"' : ""}>模型指纹测试</a></nav>`;
  }

  function connectionFields() {
    return `<label class="tool-field tool-wide">API 接口地址<input name="endpoint" type="url" required placeholder="https://api.example.com/v1" maxlength="500" autocomplete="off"></label>
      <label class="tool-field tool-wide">API Key<span class="tool-key"><input id="tool-api-key" name="key" type="password" required autocomplete="off" placeholder="sk-…" maxlength="1000"><button type="button" data-tool-action="key" aria-label="显示密钥" aria-pressed="false">显示</button></span></label>
      <div class="tool-field tool-wide"><label for="tool-model">目标模型</label><div class="tool-model-row">${renderModelField(window.modelChoices, { id: "tool-model", value: window.modelChoices[0]?.id || "" })}<button type="button" class="btn light" data-tool-action="models">获取模型</button></div></div>`;
  }

  function distribution(count = defaultCount) {
    return `<aside class="candy-distribution" aria-labelledby="candy-distribution-heading"><header><h2 id="candy-distribution-heading">本轮题目分布</h2><span id="candy-distribution-count">${count} / ${questionTotal} 题</span></header><div>${categories.map((name, i) => `<section data-candy-category="${i}"><div><h3>${esc(name)}</h3><span>${categoryOrder.slice(0, count).filter((q) => q === i).length} 题</span></div><p>${categoryDescriptions[i]}</p></section>`).join("")}</div><p>完成后，可以查看总分、正确率、四项得分和每道题的模型答案。</p></aside>`;
  }

  function candyPage() {
    return `<header class="site-page-heading"><span>CANDY TEST · 逻辑与推理</span><h1>糖果测试</h1><p>${esc(getToolContent("/tools/candy-test", window.locale).intro)}</p></header><ol class="candy-steps" aria-label="测试步骤"><li><span>01</span>连接模型</li><li><span>02</span>选择题量</li><li><span>03</span>查看结果</li></ol><div class="candy-layout"><section class="candy-settings"><div class="tool-section-heading"><h2>测试设置</h2><span>真实接口 · 独立请求</span></div><form id="model-test-form"><div class="tool-fields">${connectionFields()}</div><p class="tool-protocol">根据所选模型自动匹配接口 <span>临时凭证加密处理，完成后清除</span></p><fieldset class="candy-quantity"><legend>题量</legend><div>${[
      ...countChoices.map((count) => [
        count,
        count === questionTotal
          ? "完整题库"
          : count === 5
            ? "快速体验"
            : count === 10
              ? "常用题量"
              : "更多题目",
      ]),
    ]
      .map(
        ([count, text]) =>
          `<label><input type="radio" name="count" value="${count}" ${count === defaultCount ? "checked" : ""}><span><strong>${count}<small> 题</small></strong><span>${text}</span></span></label>`,
      )
      .join(
        "",
      )}</div></fieldset><div class="tool-submit-row"><button type="submit" class="btn primary" ${questionTotal ? "" : "disabled"}>${questionTotal ? "开始测试 →" : "暂无启用的题目"}</button></div><a class="tool-history-link" href="#/check/history">检测历史 ↗</a></form></section>${distribution()}</div>`;
  }

  function manualFields() {
    return `<form id="model-test-manual-form" ${window.fingerprintMode === "manual" ? "" : "hidden"} role="tabpanel" aria-labelledby="fingerprint-manual-tab"><div class="tool-section-heading"><h2>复制题目，把回答贴回来</h2><span>无需接口或 Key</span></div><p class="tool-form-note">每题新开一个对话，使用同一模型并关闭工具、联网和代码执行。每题至少达到要求数量的55%且不少于80个整数才计入，建议完成三题。测试题目保留中文原文，以保持测试条件一致。</p><label class="tool-field">正在使用的模型 ID（可选）<input name="manualModel" placeholder="例如：gpt-4o" maxlength="120"></label><div class="fingerprint-questions">${sampleLengths.map((length, i) => `<section><header><h3><span>${i + 1}</span>第 ${i + 1} 道数字题</h3><button type="button" class="text-link" data-tool-copy="${i}">复制题目</button></header><details><summary>查看题目 · 要求 ${length} 个数字</summary><p translate="no" lang="zh-CN" data-fingerprint-prompt="${i}" data-expected-count="${length}">${esc(prompt(i))}</p></details><label class="tool-field">第 ${i + 1} 题的模型回答<textarea name="answer${i}" rows="4" maxlength="60000" placeholder="粘贴模型返回的1–355整数序列…" data-fingerprint-answer="${i}"></textarea></label><p class="fingerprint-answer-status" data-fingerprint-status="${i}">等待粘贴回答</p></section>`).join("")}</div><div class="tool-submit-row"><button type="submit" class="btn primary">分析数字样本 →</button><button type="button" class="text-link" data-tool-action="questions">换一组题目</button></div></form>`;
  }

  function fingerprintPage() {
    return `<header class="fingerprint-heading"><span class="fingerprint-mark">${fingerprintIcon}</span><div class="site-page-heading"><span>MODEL FINGERPRINT <em>独立检测 · 不计综合分</em></span><h1>模型指纹测试</h1><p>${esc(getToolContent("/tools/model-fingerprint", window.locale).intro)}</p></div><a class="tool-history-link" href="#/check/history">检测历史 ↗</a></header><div class="fingerprint-layout"><section class="fingerprint-panel"><div class="fingerprint-tabs" role="tablist" aria-label="指纹检测方式"><button id="fingerprint-api-tab" type="button" role="tab" aria-selected="${window.fingerprintMode !== "manual"}" aria-controls="model-test-form" data-tool-mode="api">API 自动检测</button><button id="fingerprint-manual-tab" type="button" role="tab" aria-selected="${window.fingerprintMode === "manual"}" aria-controls="model-test-manual-form" data-tool-mode="manual" tabindex="-1">手动粘贴回答</button></div><form id="model-test-form" ${window.fingerprintMode === "manual" ? "hidden" : ""} role="tabpanel" aria-labelledby="fingerprint-api-tab"><div class="tool-section-heading"><h2>连接你的模型接口</h2><span>每道题独立请求</span></div><div class="tool-fields">${connectionFields()}</div><p class="tool-form-note">每轮三道独立整数题，范围为1–355，使用接口默认采样设置。单次请求默认最多等待60分钟，本站不额外设置输出 token 上限；结果与本地19款模型统计库对照。</p><div class="tool-submit-row"><button type="submit" class="btn primary">开始指纹检测 →</button></div></form>${manualFields()}</section><aside class="fingerprint-guide"><div><span>HOW IT WORKS</span><h2>一次独立的模型对照</h2><ol>${[
      ["获取数字样本", "三次独立对话，记录模型的数字选择。"],
      ["本地对比指纹", "比较数字分布与顺序特征，不使用模型自我介绍。"],
      ["保留检测记录", "结果可下载，不参与能力或综合评分。"],
    ]
      .map(
        ([title, text], i) =>
          `<li><span>0${i + 1}</span><div><h3>${title}</h3><p>${text}</p></div></li>`,
      )
      .join(
        "",
      )}</ol><footer><strong>3</strong><span>道数字题</span><p>GPT / Claude · 独立样本</p></footer></div><p>提示词、数字解析与对比算法采用ModelTrace，统计库为本地版本；相对概率不代表模型身份认证。库外模型与少量样本均不能用于官方身份鉴定。</p></aside></div>`;
  }

  function page(kind) {
    return `<article class="model-test" data-tool-kind="${kind}">${toolNav(kind)}${kind === "candy" ? candyPage() : fingerprintPage()}<p id="model-tool-status" class="tool-status" role="status" aria-live="polite"></p><section id="model-test-result" aria-live="polite"></section></article>`;
  }

  function readSample(value, expected) {
    const numbers = parseNumbers(value);
    const minimum = Math.max(80, Math.ceil(expected * 0.55));
    return {
      numbers,
      count: numbers.length,
      valid: numbers.length >= minimum,
      minimum,
    };
  }

  function status(text) {
    document.getElementById("model-tool-status").textContent = text;
  }
  window.KUGNI_MODEL_TEST = {
    page,
    questionTotal,
    categories,
    sampleLengths,
    prompt,
    readSample,
    distributionCounts: (count) =>
      categories.map(
        (_, index) =>
          categoryOrder.slice(0, count).filter((category) => category === index)
            .length,
      ),
  };
  return window.KUGNI_MODEL_TEST;
}
