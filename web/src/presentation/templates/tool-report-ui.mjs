import { fingerprintReport } from "../fingerprint-report.mjs";
import { stationAction } from "../report-actions.mjs";
// Approved prototype presentation. API actions live in public-controller.tsx.
export default function create(window) {
  const document = window.document;
  const matchMedia = window.matchMedia;
  const location = window.location;
  const data = window.KUGNI_TOOL_REPORT_DATA;

  const esc = (value) =>
    String(value ?? "").replace(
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

  const paths = {
    arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    back: '<path d="M19 12H5m6-6-6 6 6 6"/>',
    poster:
      '<rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="9" cy="9" r="1.5"/><path d="m5 18 5-5 3 3 3-4 4 5"/>',
    link: '<path d="m10 14 4-4m-6 6-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 10a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-1 1"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
    refresh: '<path d="M20 8a8 8 0 1 0 0 8M20 2v6h-6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 7v1m0 3v6"/>',
  };

  const icon = (name) =>
    `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.info}</svg>`;

  const stamp = (at) =>
    new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(at);

  const names = { candy: "糖果测试", fingerprint: "模型指纹测试" };

  let current = null;

  function modelMark(model) {
    const brand = [
      [/gpt|openai|codex/i, "openai"],
      [/claude|sonnet|opus/i, "claude"],
      [/gemini/i, "gemini"],
      [/deepseek/i, "deepseek"],
      [/grok/i, "grok"],
      [/qwen/i, "qwen"],
      [/kimi|moonshot/i, "moonshot"],
      [/glm|zhipu/i, "zhipu"],
    ].find(([pattern]) => pattern.test(model));
    return brand
      ? `<img src="assets/brands/${brand[1]}.svg" alt="" class="brand-icon report-model-mark" width="18" height="18">`
      : icon("info");
  }

  function actions(report, again = true, featured = false) {
    const buttons = featured
      ? [
          ["poster", "poster", "分享海报"],
          ["link", "link", "复制链接"],
          ["export", "download", "下载 JSON"],
        ]
      : [
          ["export", "download", "下载 JSON"],
          ["poster", "poster", "分享海报"],
          ["link", "link", "复制链接"],
        ];
    return `<div class="tool-report-actions${featured ? " report-heading-actions" : ""}">${stationAction(report.station, esc, "report-button")}${again ? `<a class="report-button report-button-primary" href="#/check/${report.tool}">${icon("refresh")}再测一次</a>` : ""}${buttons.map(([action, mark, text]) => `<button type="button" class="report-button${featured && action === "poster" ? " report-button-primary" : ""}" data-tool-report-action="${action}">${icon(mark)}${text}</button>`).join("")}</div>`;
  }

  function metadata(report) {
    return `<div class="tool-report-meta"><span>${modelMark(report.model)}${esc(report.model || "未填写模型")}</span><span>${icon("clock")}<time datetime="${new Date(report.at).toISOString()}">${esc(stamp(report.at))} UTC+8</time></span><span class="report-kind-tag">${report.example ? "本地示例" : report.tool === "fingerprint" ? (report.manual ? "手动粘贴分析" : "API自动检测") : "本轮结果"}</span></div>`;
  }

  function questionRows(report) {
    return report.questions
      .map((question) => {
        const correct =
          !question.missed && question.answer === question.sampleAnswer;
        return `<li id="tool-question-${question.id}" data-question-outcome="${question.missed ? "pending" : correct ? "correct" : "wrong"}"><span class="report-question-number">${String(question.id).padStart(2, "0")}</span><div class="report-question-body"><span class="report-question-category">${esc(question.category)}</span><h3 translate="no">${esc(question.question)}</h3><p class="report-model-answer">示例模型答案：<strong translate="no">${question.missed ? esc(question.error || "未执行") : question.sampleAnswer === null ? "未识别选项" : String.fromCharCode(65 + question.sampleAnswer) + " · " + esc(question.options[question.sampleAnswer])}</strong></p>${question.rawAnswer ? `<details><summary>模型原始回答</summary><pre translate="no">${esc(question.rawAnswer)}</pre></details>` : ""}<details><summary>选项与参考答案</summary><ol type="A" translate="no">${question.options.map((option) => `<li>${esc(option)}</li>`).join("")}</ol><p><strong>参考答案：${String.fromCharCode(65 + question.answer)}</strong></p><p translate="no">${esc(question.explanation)}</p></details></div><span class="report-outcome ${correct ? "is-correct" : "is-wrong"}">${question.missed ? "未完成" : correct ? "答对" : "答错"}</span></li>`;
      })
      .join("");
  }

  function candyView(report) {
    const verdict = !report.complete
      ? "部分完成"
      : report.correct === report.total
        ? "全部答对"
        : report.score >= 60
          ? "有题需留意"
          : "多题未答对";
    return `<article class="tool-report candy-report" aria-label="糖果测试报告"><a class="report-back" href="#/check/candy">${icon("back")}返回糖果测试</a><header class="tool-report-heading"><span>CANDY REPORT · 本轮测试报告</span><h1>糖果测试报告</h1>${metadata(report)}</header><p class="report-demo-note">${icon("info")}本地示例 · 未调用接口，以下分数和答案用于展示报告布局。</p>${actions(report)}<section class="candy-report-scorebar test-result-heading" aria-label="本轮结果"><div class="report-score-main"><div class="report-score-ring" style="--report-score:${report.score ?? 0}%"><div><strong>${report.score ?? "—"}</strong><span>/ 100</span></div></div><div><span>本轮示例得分</span><h2>${verdict}</h2><p>${report.total} 道固定选择题 · 已完成 ${report.answered ?? report.total} 道</p></div></div><dl><div><dt>示例判定</dt><dd class="report-verdict">${report.score === 100 ? "正常" : report.score >= 60 ? "需留意" : "异常"}</dd></div><div><dt>答对</dt><dd>${report.correct} / ${report.total}</dd></div><div><dt>题目正确率</dt><dd>${report.score == null ? "—" : report.score + "%"}</dd></div></dl></section><section class="report-dimensions"><h2>维度得分</h2><div class="test-category-scores">${window.KUGNI_MODEL_TEST.categories
      .map((name, index) => {
        const rows = report.questions.filter(
            (question) => !question.missed && question.category === name,
          ),
          correct = rows.filter(
            (question) => question.answer === question.sampleAnswer,
          ).length,
          score = rows.length ? Math.round((correct / rows.length) * 100) : 0;
        return `<div data-dimension="${index}"><div><span>${name}</span><strong>${rows.length ? score + " 分" : "未覆盖"}</strong></div><span class="report-progress"><i style="width:${score}%"></i></span><small>${rows.length ? correct + " / " + rows.length + " 题答对" : "本轮未抽取该类题目"}</small></div>`;
      })
      .join(
        "",
      )}</div></section><div class="candy-report-grid"><section class="report-question-card"><header><h2>题目明细</h2><div class="report-question-filters" role="group" aria-label="筛选答题结果">${[
      ["all", "全部"],
      ["wrong", "只看答错"],
      ["correct", "只看答对"],
    ]
      .map(
        ([value, label]) =>
          `<button type="button" data-report-question-filter="${value}" aria-pressed="${value === "all"}">${label}</button>`,
      )
      .join(
        "",
      )}</div></header><ol class="test-question-list">${questionRows(report)}</ol></section><aside class="report-question-nav"><h2>答题导航</h2><div>${report.questions.map((question) => `<button type="button" class="${question.answer === question.sampleAnswer ? "is-correct" : "is-wrong"}" data-report-question-jump="${question.id}" aria-label="第 ${question.id} 题，${question.answer === question.sampleAnswer ? "示例答对" : "示例答错"}">${String(question.id).padStart(2, "0")}</button>`).join("")}</div><p><span class="is-correct">● 答对</span><span class="is-wrong">● 答错</span></p><p class="report-result-note">这只是固定示例。本轮答题结果不能单独用于判断整个站点的质量或模型身份。</p><a href="#/methodology">查看测试方法 ${icon("arrow")}</a></aside></div><footer class="tool-report-footer"><a href="#/check/history">查看检测记录 ${icon("arrow")}</a>${actions(report, false)}</footer></article>`;
  }

  function fingerprintView(report) {
    return fingerprintReport(report, {
      esc,
      icon,
      metadata,
      actions,
      modelMark,
    });
  }

  function page(tool) {
    try {
      current = data.resolve(tool);
      return (
        (tool === "candy" ? candyView(current) : fingerprintView(current)) +
        '<p id="tool-report-status" class="tool-report-status" role="status" aria-live="polite"></p>'
      );
    } catch {
      current = null;
      return `<section class="tool-report report-unavailable"><span>${names[tool]}</span><h1>报告链接无效或已损坏</h1><p>请检查是否复制了完整链接，或重新运行测试。</p><a class="report-button report-button-primary" href="#/check/${tool}">返回测试</a><a class="report-button" href="#/check/${tool}/result?example=1">查看示例报告</a></section>`;
    }
  }

  function historyPanel() {
    const records = data.history();
    return `<section class="tool-report-history" aria-labelledby="tool-history-heading"><header class="report-section-heading"><div><h2 id="tool-history-heading">糖果与指纹测试记录</h2><p>仅保存在当前浏览器 · 最近 20 份 · 不保存 Key 或原始回答</p></div>${records.length ? '<button type="button" class="report-button" data-tool-report-action="clear-history">清空专项记录</button>' : ""}</header>${records.length ? `<div>${records.map(({ report }) => `<article><div>${modelMark(report.model)}<div><strong>${names[report.tool]}${report.example ? " · 示例" : ""}</strong><span>${esc(report.model || "未填写模型")} · ${esc(stamp(report.at))}</span></div></div><strong>${report.tool === "candy" ? report.score + " 分" : report.evidence.filter((item) => item.count).length + " / 3 有效"}</strong><a class="report-button" href="${esc(data.shareURL(report))}">查看报告 ${icon("arrow")}</a></article>`).join("")}</div>` : '<p class="report-history-empty">运行糖果测试或指纹测试后，可在这里回看报告。</p>'}</section>`;
  }
  window.KUGNI_TOOL_REPORTS = {
    page,
    candyView,
    fingerprintView,
    historyPanel,
    stamp,
  };
  return window.KUGNI_TOOL_REPORTS;
}
