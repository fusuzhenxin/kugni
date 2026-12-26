const labels = {
  match: "一致",
  different: "候选不同",
  uncertain: "待判断",
  uncalibrated: "未校准",
  insufficient: "样本不足",
  failed: "请求失败",
};

export function stationTestsOverview(station, esc) {
  const summaries = station.modelTests || [];
  const trigger = (family, kind, text, cls = "") =>
    `<button type="button" class="${cls}" data-station-tests="${esc(station.slug)}" data-test-family="${family}" data-test-kind="${kind}">${text}</button>`;
  const fingerprintFamily =
    summaries.find((row) => row.fingerprint?.total)?.family || "GPT";
  const pelicanFamily =
    summaries.find((row) => row.pelican?.count)?.family || fingerprintFamily;
  const rows = ["GPT", "Claude"].map((family) => {
    const item = summaries.find((row) => row.family === family);
    const history = item?.fingerprint?.history || [];
    const latest = history.at(-1);
    const samples = history.slice(-12);
    const marks = Array.from(
      { length: 12 - samples.length },
      () => '<i class="sample-empty" aria-hidden="true"></i>',
    )
      .concat(
        samples.map(
          (row) =>
            `<i class="sample-${esc(row.state)}" aria-hidden="true"></i>`,
        ),
      )
      .join("");
    return trigger(
      family,
      "fingerprint",
      `<span class="station-test-family">${family}</span>${
        history.length
          ? `<span class="station-test-strip" aria-hidden="true">${marks}</span><span class="station-test-badge is-${esc(latest.state)}">${labels[latest.state] || "待判断"}${latest.state === "match" ? ` ${item.fingerprint.matched}/${item.fingerprint.total}` : ""}</span>`
          : '<span class="station-test-no-data">暂无公开记录</span>'
      }`,
      "station-test-family-row",
    );
  });
  return `<div class="station-model-tests"><div class="station-model-tests-links">${trigger(fingerprintFamily, "fingerprint", "模型指纹")}
    <span aria-hidden="true">·</span>${trigger(pelicanFamily, "pelican", '鹈鹕测试 <span aria-hidden="true">›</span>')}</div>${rows.join("")}</div>`;
}
