// Provider-reported request metrics; never substitute for KUGNI key tests or TTFT.
const positive = (value) =>
  typeof value === "number" && Number.isFinite(value) && value > 0;
export const sourceLatency = (channel) =>
  positive(channel?.avgLatencyMs)
    ? `${Math.round(channel.avgLatencyMs).toLocaleString("en-US")} ms`
    : "—";
export const sourceThroughput = (channel, esc) =>
  positive(channel?.avgTps)
    ? `<small class="channel-source-state" title="来源平均输出速度">吞吐 ${esc(Number(channel.avgTps.toFixed(2)))} t/s</small>`
    : "";
export function sourceOverview(site, esc) {
  if (site.channelSnapshot?.historyKind === "configuration") {
    const groups = site.channelSnapshot.channels || [];
    return `<span>来源开放分组 <b>${groups.filter((row) => row.sourceAvailable === true).length} / ${groups.length}</b></span><span>调用成功率 <b>暂无监测</b></span>`;
  }

  const metrics = site.channelSnapshot?.performanceSummary;
  if (!metrics) {
    const channels = site.channelSnapshot?.channels;
    if (!channels) return "<span>来源监控 <b>尚未接入</b></span>";
    return `<span>来源监测项 <b>${channels.length}</b></span><span>当前正常 <b>${channels.filter((row) => row.status === "正常").length}</b></span><span>待核验 <b>${channels.filter((row) => ["未知", "未核验"].includes(row.status)).length}</b></span>`;
  }
  if (
    metrics.successRate == null &&
    metrics.avgLatencyMs == null &&
    metrics.avgTps == null
  ) {
    return `<span>有统计型号 <b>${site.channelSnapshot.summaryModelCount ?? "—"}</b></span><span>全站汇总 <b>来源未提供</b></span>`;
  }
  const rate =
    typeof metrics.successRate === "number" &&
    Number.isFinite(metrics.successRate) &&
    metrics.successRate >= 0 &&
    metrics.successRate <= 100
      ? Number(metrics.successRate.toFixed(2)) + "%"
      : "—";
  return `<span title="来源24小时请求统计；排除业务拒绝，非本站实测">来源请求成功率 <b>${esc(rate)}</b></span><span title="完整请求平均耗时，不是首字响应时间">来源平均请求耗时 <b>${esc(sourceLatency(metrics))}</b></span><span>来源吞吐 <b>${positive(metrics.avgTps) ? esc(Number(metrics.avgTps.toFixed(2))) + " t/s" : "—"}</b></span>`;
}
