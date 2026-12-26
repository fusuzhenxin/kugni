export function fingerprintReport(
  report,
  { esc, icon, metadata, actions, modelMark },
) {
  const fp = report.fingerprint || {},
    candidates = fp.candidates || [];
  const percent = (value) =>
    Number.isFinite(value) ? (value * 100).toFixed(1) + "%" : "—";
  const valid =
    fp.usedOutputs ??
    report.evidence.filter((sample) => sample.accepted).length;
  const table = (rows, offset = 0) =>
    `<div class="report-candidates-scroll"><table><thead><tr><th>排名</th><th>候选模型</th><th>家族</th><th>库内相对概率</th></tr></thead><tbody>${rows.map((row, index) => `<tr><td>${offset + index + 1}</td><td><strong>${modelMark(row.model)}${esc(row.name || row.model)}</strong><small>${esc(row.model)}</small></td><td>${esc(row.family || "—")}</td><td><div class="report-candidate-probability"><span class="report-progress"><i style="width:${Math.min(100, Math.max(0, (row.probability || 0) * 100))}%"></i></span><b>${percent(row.probability)}</b></div></td></tr>`).join("")}</tbody></table></div>`;
  const known = candidates.some((row) => row.model === report.model);
  return `<article class="tool-report fingerprint-report" aria-label="模型指纹测试报告"><a class="report-back" href="#/check/fingerprint">${icon("back")}返回模型指纹测试</a><header class="tool-report-heading report-heading-with-actions"><div class="report-heading-main"><span>MODELTRACE · 独立模型对照</span><h1>模型指纹测试报告</h1>${metadata(report)}</div>${actions(report, false, true)}</header><section class="fingerprint-result"><header class="report-section-heading"><h2>指纹对比结果</h2><span class="report-complete">${fp.prediction ? (valid === 3 ? "检测完成" : "部分完成") : "有效样本不足"}</span></header>
    <div class="fingerprint-result-hero test-result-heading"><div><span>库内最接近的候选</span><h2>${esc(fp.predictionName || fp.prediction || "暂未获得有效候选")}</h2><p>${esc(fp.prediction || "请查看下方采样记录")}</p></div><div class="fingerprint-probability"><strong>${percent(fp.probability)}</strong><span>库内相对概率</span></div></div>
    <dl class="fingerprint-result-facts"><div><dt>填写的模型</dt><dd>${esc(report.model || "未填写")}</dd></div><div><dt>家族对照</dt><dd>${esc(fp.family || "—")} · ${percent(fp.familyProbability)}</dd></div><div><dt>有效回答</dt><dd>${valid} / 3</dd></div></dl>
    <p class="report-result-note">${fp.prediction && report.model && !known ? "填写的模型ID不在当前统计库中。" : ""}${esc(report.conclusion)}${fp.bank ? ` 统计库：${fp.bank.models}款模型 · ${esc(fp.bank.builtAt.slice(0, 10))}。` : "此为旧版采样记录，未使用ModelTrace统计库。"}</p>
    <section class="report-candidates"><div class="report-section-heading"><h2>候选模型对照</h2><span>${candidates.length} 个库内候选</span></div>${candidates.length && fp.prediction ? table(candidates.slice(0, 5)) + (candidates.length > 5 ? `<details class="report-more-candidates"><summary>查看全部 ${candidates.length} 个候选</summary>${table(candidates.slice(5), 5)}</details>` : "") : '<p class="report-candidates-empty">没有足够的有效数字回答，暂时无法对比指纹。</p>'}</section>
    <div class="test-evidence">${report.evidence.map((sample) => `<details><summary><span>第 ${sample.question} 题</span><strong>${sample.count} / ${sample.expected} 个整数</strong><em>${sample.error ? "请求失败" : sample.accepted ? "已计入" : "未计入"}</em></summary><section><p>${esc(sample.error || `本题至少${Math.max(80, Math.ceil(sample.expected * 0.55))}个有效整数才计入分析。`)}</p>${sample.numbers.length ? `<pre translate="no">${esc(sample.numbers.join(", "))}</pre>` : "<p>未提供原始整数序列。</p>"}</section></details>`).join("")}</div>
    <footer class="tool-report-footer"><span>${fp.bank ? '算法与提示词：ModelTrace · <a href="/licenses/modeltrace.txt">MIT许可与数据来源</a>' : "独立采样记录"}</span>${actions(report, false)}</footer></section><div class="tool-report-bottom"><a class="report-button report-button-primary" href="#/check/fingerprint">${icon("refresh")}再测一次</a><a href="#/check/history">检测历史 →</a></div></article>`;
}
