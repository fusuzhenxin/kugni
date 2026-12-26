import { Activity, Info } from "lucide-react";
import { choose, type ProbeAttempt } from "@/lib/claude-network";

export function NetworkProbeEvidence({
  attempts,
  english,
}: {
  attempts: ProbeAttempt[];
  english: boolean;
}) {
  const t = (zh: string, en: string) => choose(english, zh, en);
  const labels = {
    response: t("收到响应", "Response received"),
    opaque: t("不透明响应", "Opaque response"),
    error: t("读取失败", "Read failed"),
    timeout: t("本次超时", "Timed out"),
    cancelled: t("已取消", "Cancelled"),
    ice: t("发现公网候选", "Public ICE candidate"),
    unknown: t("未获得证据", "No evidence"),
  };
  return (
    <section className="ce-card ce-probe-evidence">
      <div className="ce-card-heading">
        <h2>
          <Activity size={19} />
          {t("本次请求依据", "Request evidence for this run")}
        </h2>
        <span className="ce-tag">
          {attempts.length} {t("条记录", "records")}
        </span>
      </div>
      <p className="ce-note">
        <Info size={14} />
        {t(
          "以下记录来自本轮实际请求。查询参数和完整 IP 已隐藏；不透明响应的 HTTP 状态不可读，不代表 API 鉴权或调用成功。",
          "These records come from this run's requests. Query parameters and full IPs are hidden. Opaque HTTP status is unreadable and does not verify API authorization or invocation.",
        )}
      </p>
      <div className="ce-evidence-scroll">
        <table>
          <thead>
            <tr>
              <th>{t("请求目标", "Target")}</th>
              <th>{t("结果", "Outcome")}</th>
              <th>HTTP</th>
              <th>{t("耗时", "Duration")}</th>
            </tr>
          </thead>
          <tbody>
            {attempts.map((attempt, i) => (
              <tr key={attempt.at + i}>
                <td>
                  <code>{attempt.target}</code>
                  <small>
                    {new Date(attempt.at).toLocaleTimeString(
                      english ? "en-US" : "zh-CN",
                    )}
                  </small>
                </td>
                <td>
                  <span>{labels[attempt.state]}</span>
                  {["error", "timeout", "unknown"].includes(attempt.state) && (
                    <small>
                      {t(
                        "可能受网络、CORS 或浏览器策略影响",
                        "May be affected by network, CORS or browser policy",
                      )}
                    </small>
                  )}
                </td>
                <td>
                  {attempt.state === "opaque"
                    ? t("不可读", "Unreadable")
                    : (attempt.httpStatus ?? "—")}
                </td>
                <td>{attempt.ms} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ce-note">
        {t(
          "IP 情报由标注的第三方来源返回，可能有误差。STUN 行记录 ICE 候选收集，不表示两个 STUN 服务都已响应。",
          "IP intelligence comes from the listed third parties and may be inaccurate. The STUN row records ICE collection; it does not imply both STUN servers responded.",
        )}
      </p>
    </section>
  );
}
