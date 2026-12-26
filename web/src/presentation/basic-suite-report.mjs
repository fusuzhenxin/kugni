const labels = {
  pass: "通过",
  warn: "留意",
  fail: "未通过",
  skip: "不支持 / 未执行",
  error: "没测成",
  stop: "已停止",
  pending: "未执行",
  running: "进行中",
};
const marks = [
  '<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16"/>',
  '<path d="M9 3H7a2 2 0 0 0-2 2v4a3 3 0 0 1-2 3 3 3 0 0 1 2 3v4a2 2 0 0 0 2 2h2m6-18h2a2 2 0 0 1 2 2v4a3 3 0 0 0 2 3 3 3 0 0 0-2 3v4a2 2 0 0 1-2 2h-2"/>',
  '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8m-4-3v3M7 9h10M7 13h6"/>',
  '<path d="M4 7h15l-3-3m4 13H5l3 3M4 7v5m16 5v-5"/>',
  '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  '<path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3m6 0h4"/>',
  '<path d="M8 3v5m8-5v5M6 8h12v3a6 6 0 0 1-12 0V8Zm6 9v4"/>',
  '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m3 17 6-5 4 4 4-6 4 5"/>',
  '<path d="M9 15c0-2-3-3-3-7a6 6 0 0 1 12 0c0 4-3 5-3 7m-6 3h6m-5 3h4"/>',
  '<path d="M4 20V10m6 10V4m6 16v-7m-14 7h20"/>',
  '<path d="M3 10a9 9 0 1 1 1 8M3 3v7h7m2-4v6l4 2"/>',
  '<path d="M13 3H5v18h6m2-18v5h5l-5-5ZM8 12h4m-4 4h2"/><circle cx="17" cy="17" r="4"/><path d="m20 20 2 2"/>',
];
const icon = (body) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const shield = icon('<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/>');
const poster = icon(
  '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="9" r="1.5"/><path d="m3 18 6-6 4 4 4-5 4 5"/>',
);
const link = icon(
  '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2m2 4a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2"/>',
);
const copy = icon(
  '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 3H5a2 2 0 0 0-2 2v11"/>',
);

import { stationAction } from "./report-actions.mjs";

export function basicSuiteReport(record, esc) {
  const e = record.evidence,
    rows = e.checks,
    samples = e.samples || [];
  const counts = Object.fromEntries(
    ["pass", "warn", "fail", "skip", "error", "stop"].map((key) => [
      key,
      rows.filter((row) => row.status === key).length,
    ]),
  );
  const score =
    typeof record.score === "number" && Number.isFinite(record.score)
      ? Math.max(0, Math.min(100, record.score))
      : null;
  const tone = e.cancelled
    ? "stopped"
    : score == null || !e.success
      ? "neutral"
      : score >= 80
        ? "good"
        : score >= 60
          ? "warn"
          : "bad";
  const title = e.cancelled
    ? "检测已停止"
    : e.success
      ? "检测完成"
      : "本次未取得有效结果";
  const stat = (label, value) =>
    `<div><span>${label}</span><strong>${esc(value ?? "—")}</strong></div>`;
  const seconds = (value) =>
    typeof value === "number" && Number.isFinite(value)
      ? (value / 1000).toFixed(1) + "s"
      : "—";
  const number = (value) =>
    typeof value === "number" && Number.isFinite(value)
      ? value.toLocaleString("en-US")
      : "—";
  const utc = /(?:Z|[+-]\d{2}:\d{2})$/.test(record.date)
    ? record.date
    : record.date + "Z";
  const time = new Date(utc).toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai",
    hour12: false,
  });
  const usage = (keys) => {
    const values = samples.flatMap((sample) =>
      Object.entries(sample.usage || {})
        .filter(
          ([key, value]) => keys.includes(key) && typeof value === "number",
        )
        .map(([, value]) => value),
    );
    return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
  };
  const evidence = (row) =>
    (row.sampleIndices || [])
      .map((position) => samples[position])
      .filter(Boolean);
  const response = (row) => {
    const values = evidence(row).map((sample) => sample.raw ?? sample);
    return values.length
      ? JSON.stringify(values.length === 1 ? values[0] : values, null, 2)
      : row.summary || "本项没有保存响应正文。";
  };
  const circumference = 2 * Math.PI * 44;
  return `<section class="connection-report relay-suite-report" data-report-tone="${tone}" aria-label="中转站检测报告">
    <div class="cr-top"><div><a href="/tools/api-check/">中转站检测</a><span> / 检测报告</span></div><div class="cr-actions">${stationAction(record.station, esc)}<button class="cr-button" data-report-action="poster">${poster}分享海报</button><button class="cr-button" data-report-action="link">${link}复制链接</button><button class="cr-button" data-report-action="export">下载 JSON</button><a class="cr-button" href="/tools/api-check/">重新检测 →</a></div></div>
    <div class="cr-summary">
      <div class="cr-score"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="cr-track" cx="50" cy="50" r="44"/><circle class="cr-value" cx="50" cy="50" r="44" style="stroke-dasharray:${(circumference * (score ?? 0)) / 100} ${circumference}"/></svg><strong>${esc(score ?? "—")}</strong><small>${score == null ? "未评分" : "/ 100"}</small></div>
      <div class="cr-identity"><h1>${shield}${title}</h1><strong translate="no">${esc(record.model)}</strong><p>${esc(e.protocol || "")}</p><div class="cr-outcomes"><span class="probe-badge pass">${counts.pass} 项通过</span>${counts.warn ? `<span class="probe-badge warn">${counts.warn} 项留意</span>` : ""}${counts.fail ? `<span class="probe-badge fail">${counts.fail} 项未通过</span>` : ""}${counts.skip + counts.error + counts.stop ? `<span>${counts.skip + counts.error + counts.stop} 项不支持或未完成</span>` : ""}</div></div>
      <dl class="cr-meta"><dt>检测时间</dt><dd>${esc(time)}</dd><dt>检测模型</dt><dd translate="no">${esc(record.model)}</dd><dt>检测范围</dt><dd>完整中转站检测 · 14项</dd></dl>
    </div>
    <div class="cr-stats">${stat("首次响应", seconds(samples[0]?.elapsedMs))}${stat("总耗时", seconds(e.elapsedMs))}${stat("输入 tokens", number(usage(["input_tokens", "prompt_tokens", "promptTokenCount"])))}${stat("输出 tokens", number(usage(["output_tokens", "completion_tokens", "candidatesTokenCount"])))}${stat("检测请求数", e.requestCount ?? samples.length)}</div>
    <div class="cr-toolbar"><div class="cr-tabs" role="tablist" aria-label="报告内容"><button id="cr-report-tab" role="tab" aria-controls="cr-report-panel" aria-selected="true" data-report-action="report">检测报告</button><button id="cr-raw-tab" role="tab" aria-controls="cr-raw-panel" aria-selected="false" data-report-action="raw">原始服务器响应</button></div><span id="cr-counted-note">${esc(e.counted ?? "—")} 项计入基础分</span><button id="cr-copy-raw" class="cr-button" data-report-action="copyraw" hidden>${copy}复制 JSON</button></div>
    <div id="cr-report-panel" class="cr-panel" role="tabpanel" aria-labelledby="cr-report-tab">${rows
      .map(
        (row, index) =>
          `<details id="cr-check-${index}" class="cr-item" data-check-status="${esc(row.status)}"><summary><span class="cr-number">${String(index + 1).padStart(2, "0")}</span><span class="cr-item-text"><strong>${esc(row.label)}</strong><span>${esc(row.summary)}</span></span><span class="cr-status-tag ${esc(row.status)}">${labels[row.status] || "未执行"}</span><span class="cr-chevron">⌄</span></summary><div class="cr-evidence">${
            evidence(row).length
              ? evidence(row)
                  .map(
                    (sample) =>
                      `<pre translate="no">${esc(JSON.stringify(sample, null, 2))}</pre>`,
                  )
                  .join("")
              : `<p>${esc(row.summary)}</p>`
          }</div></details>`,
      )
      .join("")}</div>
    <div id="cr-raw-panel" class="cr-panel" role="tabpanel" aria-labelledby="cr-raw-tab" hidden>${e.sharedSummary ? '<p class="cr-share-note">分享版仅展示已保存的响应摘要。</p>' : ""}<table class="cr-response-table"><thead><tr><th>检测维度</th><th>原始响应值</th></tr></thead><tbody>${rows
      .map((row, index) => {
        const text = response(row),
          long = text.split("\n").length > 3 || text.length > 180;
        return `<tr><th scope="row"><button class="cr-dimension" data-report-check="${index}">${icon(marks[index] || marks[0])}<span>${esc(row.label)}</span></button></th><td><div class="cr-response-fold"><pre id="cr-response-${index}" translate="no">${esc(text)}</pre>${long ? `<button class="cr-response-more" type="button" data-report-expand aria-expanded="false" aria-controls="cr-response-${index}">查看更多</button>` : ""}</div></td></tr>`;
      })
      .join("")}</tbody></table></div>
    <details class="cr-method"><summary>检测口径与更多指标</summary><div class="cr-method-metrics">${stat("首字响应", seconds(e.ttftMs))}${stat("流式输出速度", e.tokensPerSecond == null ? "—" : e.tokensPerSecond + " tokens/s")}${stat("平均请求耗时", seconds(e.averageLatencyMs))}</div><p>${esc(e.scoreFormula || "通过1分，留意0.5分，未通过0分；不支持、异常及未执行不计分。")}</p><p>${esc(e.conclusion || "基础分仅反映本轮协议与功能表现，不作为模型身份结论。")}</p></details>
    <div class="cr-footnote"><p><a href="/tools/candy-test/">糖果测试 →</a><a href="/tools/model-fingerprint/">模型指纹 →</a><a href="/tools/history/">检测历史 →</a></p></div>
  </section>`;
}
