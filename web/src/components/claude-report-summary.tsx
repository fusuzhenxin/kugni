import { Globe2 } from "lucide-react";
import {
  assessNetwork,
  choose,
  maskIP,
  type NetworkReport,
} from "@/lib/claude-network";

const names: Record<string, [string, string]> = {
  region: ["地区合规", "Region"],
  quality: ["IP 纯净度", "IP quality"],
  leak: ["防泄露", "Leak checks"],
  environment: ["环境一致", "Consistency"],
  routing: ["分流路径", "Routing"],
};

export function ClaudeReportSummary({
  report,
  assessment,
  en,
  showIP,
  stable,
}: {
  report: NetworkReport;
  assessment: ReturnType<typeof assessNetwork>;
  en: boolean;
  showIP: boolean;
  stable: "first" | "same" | "changed" | "unknown";
}) {
  const t = (zh: string, english: string) => choose(en, zh, english);
  const address = (ip?: string | null) => (showIP ? ip || "—" : maskIP(ip));
  const stability = {
    first: t("首次建立基线", "First baseline"),
    same: t("稳定未变", "Unchanged"),
    changed: t("出口已变化", "Exit changed"),
    unknown: t("未知", "Unknown"),
  }[stable];
  const risk =
    assessment.score === null
      ? t("环境证据不足", "Insufficient environment evidence")
      : assessment.tone === "danger"
        ? t("高风险信号 · 优先排查", "High-risk signals · Review first")
        : assessment.tone === "warn"
          ? t("存在差异 · 建议核对", "Differences · Review suggested")
          : t("已测项目一致", "Measured checks consistent");
  return (
    <section
      className="ce-overview ce-reference-overview"
      data-tone={assessment.tone}
      aria-label={t("检测结论与分项得分", "Conclusion and category scores")}
    >
      <div className="ce-summary-top">
        <div className="ce-result-conclusion">
          <div className="ce-result-eyebrow">
            <span />
            {t("网络体检报告", "NETWORK REPORT")}
          </div>
          <h3>{assessment.title}</h3>
          <p>{assessment.description}</p>
          <div className="ce-facts-strip ce-result-facts">
            <div>
              <span>{t("国内线路出口", "Domestic route exit")}</span>
              <strong>{address(report.domestic?.ip)}</strong>
              <small>
                {report.domestic?.text ||
                  t("国内接口观察值", "Observed by domestic endpoint")}
              </small>
            </div>
            <div>
              <span>
                <Globe2 size={12} />
                {t("本站 HTTP 出口", "HTTP exit toward this site")}
              </span>
              <strong>{address(report.exit.ip)}</strong>
              <small>
                {[report.exit.countryCode, report.exit.organization]
                  .filter(Boolean)
                  .join(" · ") || "—"}
              </small>
            </div>
            <div>
              <span>{t("同页出口稳定性", "Same-page exit stability")}</span>
              <strong>{stability}</strong>
              <small>{report.exit.asn ? `AS${report.exit.asn}` : "—"}</small>
            </div>
          </div>
        </div>
        <div className="ce-result-rating">
          <div className="ce-rating-main">
            <div
              className="ce-score-ring"
              style={
                {
                  "--ce-score": `${assessment.score ?? 0}%`,
                } as React.CSSProperties
              }
            >
              <div>
                <strong>{assessment.score ?? "—"}</strong>
                <span>
                  {assessment.grade === "—"
                    ? t("暂不评级", "No grade")
                    : `${assessment.grade} ${t("级", "grade")}`}
                </span>
              </div>
            </div>
            <div className="ce-rating-caption">
              <strong className="ce-result-risk">{risk}</strong>
              <p>{assessment.networkType}</p>
              <small>
                {t(
                  `证据覆盖 ${assessment.coverage}%`,
                  `${assessment.coverage}% evidence coverage`,
                )}
              </small>
            </div>
          </div>
          <div
            className="ce-grade-scale"
            aria-label={t("参考等级", "Reference grade")}
          >
            {["F", "C", "B", "A", "S"].map((grade) => (
              <span
                key={grade}
                className={assessment.grade === grade ? "active" : ""}
              >
                {grade}
              </span>
            ))}
          </div>
          <span className="ce-grade">
            {assessment.grade === "—"
              ? t("证据待补齐", "Incomplete evidence")
              : t("规则参考分 · 非官方评分", "Rule-based score · Not official")}
          </span>
          {assessment.regionCapApplied && (
            <span className="ce-connectivity-note">
              {t(
                "地区规则限制：参考总分封顶 24",
                "Region rule: reference total capped at 24",
              )}
            </span>
          )}
          {!assessment.connectionEvidenceComplete && (
            <span className="ce-connectivity-note">
              {t(
                "端点连接未全部确认 · 不影响环境分计算",
                "Some endpoint connections unconfirmed · Scored separately",
              )}
            </span>
          )}
        </div>
      </div>
      <div className="ce-category-scores ce-category-row">
        {assessment.categories.map((category) => (
          <div key={category.id} data-tone={category.tone}>
            <div>
              <span className="ce-category-label">
                <i />
                {names[category.id][en ? 1 : 0]}
              </span>
              <strong>
                {category.score ?? "—"}
                <small> / {category.maxScore}</small>
              </strong>
            </div>
            <div className="ce-score-track">
              <i
                style={{
                  width: `${((category.score ?? 0) / category.maxScore) * 100}%`,
                }}
              />
            </div>
            <small>
              {t(
                `证据覆盖 ${category.coverage}%`,
                `${category.coverage}% evidence coverage`,
              )}
            </small>
          </div>
        ))}
      </div>
    </section>
  );
}
