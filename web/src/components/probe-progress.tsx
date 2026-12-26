"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { localePath } from "@/presentation/localization.mjs";

type Job = Record<string, any>;
const names: Record<string, string> = {
  pass: "通过",
  warn: "留意",
  fail: "未通过",
  error: "没测成",
  skip: "未执行 / 不支持",
  stop: "已停止",
  pending: "等待执行",
  running: "进行中",
  queued: "等待执行",
  completed: "已完成",
  failed: "未完成",
  cancelled: "已停止",
  loading: "正在读取执行结果",
  processed: "已处理",
};
const basicChecks = [
  "协议识别",
  "响应结构",
  "模型回显",
  "模型一致性",
  "流式响应",
  "输出控制",
  "上下文记忆",
  "系统指令",
  "工具调用",
  "多模态",
  "推理参数",
  "用量审计",
  "缓存与重放",
  "长上下文真实性",
];

export function ProbeProgress({
  job,
  locale,
  translate: t,
  cancel,
}: {
  job: Job;
  locale: string;
  translate: (value: string) => string;
  cancel: () => Promise<void>;
}) {
  const [stopping, setStopping] = useState(false);
  const [clock, setClock] = useState(0);
  const p = job.progress || {};
  const kind = job.type || p.kind || "";
  const candy = kind === "糖果测试",
    fingerprint = kind === "模型指纹";
  const full = kind === "中转站检测";
  const active = ["queued", "running"].includes(job.status);
  const settling = job.status === "cancelled" && !job.finishedAt;
  const loading = job.status === "loading";
  const spinning = active || loading || settling;
  const total =
    p.total ||
    (full
      ? 14
      : fingerprint
        ? 3
        : candy
          ? job.questionCount || 10
          : job.total || 1);
  const completed = p.completed || 0;
  const percentage = Math.min(100, Math.round((completed / total) * 100));
  const title = candy
    ? "糖果测试结果"
    : fingerprint
      ? "模型指纹结果"
      : full
        ? "中转站检测结果"
        : kind === "鹈鹕测试"
          ? "鹈鹕测试结果"
          : "检测执行结果";
  const toolPath = candy
    ? "/tools/candy-test/"
    : fingerprint
      ? "/tools/model-fingerprint/"
      : "/tools/api-check/";
  const started = job.startedAt || job.createdAt;
  const stamp = (value: string) =>
    new Date(
      /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + "Z",
    ).getTime();
  const elapsed = started
    ? Math.max(
        0,
        Math.floor(
          ((job.finishedAt ? stamp(job.finishedAt) : clock || Date.now()) -
            stamp(started)) /
            1000,
        ),
      )
    : null;
  const rows: Job[] = full
    ? p.checks ||
      basicChecks.map((label, index) => ({
        id: index,
        label,
        status: job.status === "cancelled" ? "stop" : "pending",
      }))
    : fingerprint
      ? Array.from({ length: 3 }, (_, index) => ({
          id: index,
          label: t("独立数字采样") + " " + (index + 1),
          status:
            index < completed
              ? "processed"
              : job.status === "running" && index === completed
                ? "running"
                : job.status === "cancelled"
                  ? "stop"
                  : "pending",
          summary:
            index < completed ? "本题请求已结束；有效性以最终报告为准。" : "",
        }))
      : [];

  useEffect(() => {
    if (!active && !settling) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active, settling]);

  return (
    <section className="container page">
      <article
        className="connection-report execution-result"
        aria-label={t("检测执行结果")}
      >
        <div className="cr-top">
          <div>
            <a href={localePath(toolPath, locale)}>{t("返回测试")}</a>
            <span> / {t("本次执行")}</span>
          </div>
          <a className="cr-button" href={localePath("/tools/history/", locale)}>
            {t("检测历史")} →
          </a>
        </div>
        <div className="cr-summary probe-live-summary">
          <div
            className={"probe-live-ring" + (spinning ? " is-running" : "")}
            style={{ "--probe-progress": percentage + "%" } as CSSProperties}
          >
            {spinning && (
              <svg
                className="probe-live-spinner"
                viewBox="0 0 100 100"
                aria-hidden="true"
              >
                <circle cx="50" cy="50" r="47" />
              </svg>
            )}
            <strong>{loading ? "…" : percentage + "%"}</strong>
            <small>{t("执行进度")}</small>
          </div>
          <div className="cr-identity">
            <span className="probe-badge running" role="status">
              {t(names[job.status] || job.status)}
            </span>
            <h1>{t(title)}</h1>
            {job.model && <strong translate="no">{job.model}</strong>}
            <p>
              {loading
                ? t("正在读取执行结果")
                : settling
                  ? t("已停止后续检测，正在保存已取得的结果。")
                  : active
                    ? t("离开页面后检测仍会继续，可从检测历史返回。")
                    : t("本次执行已结束，可以重新检测或返回历史记录。")}
            </p>
          </div>
          <dl className="cr-meta">
            <dt>{t("接口协议")}</dt>
            <dd>{job.protocol || "—"}</dd>
            <dt>{t("已完成")}</dt>
            <dd>{loading ? "—" : completed + " / " + total}</dd>
            <dt>{t("执行耗时")}</dt>
            <dd>{elapsed == null ? "—" : elapsed + " s"}</dd>
          </dl>
        </div>
        <div className="probe-progress" aria-label={t("检测进度")}>
          <div className="probe-progress-toolbar">
            <h2>
              {t(candy ? "答题进度" : fingerprint ? "采样进度" : "逐项检测")}
            </h2>
            {active && (
              <button
                className="cr-button"
                disabled={stopping}
                onClick={async () => {
                  setStopping(true);
                  try {
                    await cancel();
                  } finally {
                    setStopping(false);
                  }
                }}
              >
                {t(stopping ? "正在停止…" : "停止检测")}
              </button>
            )}
            {!active && !loading && !settling && (
              <a
                className="cr-button cr-primary"
                href={localePath(toolPath, locale)}
              >
                {t("重新检测")} →
              </a>
            )}
          </div>
          <progress aria-label={t("执行进度")} value={completed} max={total} />
          {candy && (
            <div className="probe-candy-counts">
              <span>
                {t("已完成")}{" "}
                <strong>
                  {completed} / {total}
                </strong>
              </span>
              <span>
                {t("答对")} <strong>{p.correct || 0}</strong>
              </span>
            </div>
          )}
          {p.current && candy && (
            <p role="status">
              {t("正在执行第")} {p.current} / {total} {t("题")}
            </p>
          )}
          {active && p.stream && (
            <p role="status">
              {locale === "en"
                ? p.stream.phase === "receiving"
                  ? "Receiving model output"
                  : p.stream.phase === "connecting"
                    ? "Connecting to API"
                    : "Waiting for model output"
                : p.stream.phase === "receiving"
                  ? "正在接收模型输出"
                  : p.stream.phase === "connecting"
                    ? "正在连接接口"
                    : "等待模型输出"}
              {p.stream.receivedChars > 0
                ? ` · ${p.stream.receivedChars} ${locale === "en" ? "characters received" : "字符已接收"}`
                : ""}
              {p.stream.timeoutSeconds
                ? ` · ${locale === "en" ? "Request limit" : "单次请求上限"} ${Math.round(p.stream.timeoutSeconds / 60)} ${locale === "en" ? "min" : "分钟"}`
                : ""}
            </p>
          )}
          {p.question && (
            <div className="probe-current-question" translate="no">
              <h3>{p.question.title}</h3>
              <p>{p.question.prompt}</p>
              <ol type="A">
                {p.question.options.map((option: string, index: number) => (
                  <li key={index}>{option}</li>
                ))}
              </ol>
            </div>
          )}
          {!!rows.length && (
            <ol className="probe-progress-checks">
              {rows.map((row, index) => (
                <li key={row.id} data-check-status={row.status}>
                  <span className="cr-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="cr-item-text">
                    <strong>{t(row.label)}</strong>
                    {row.summary && <span>{t(row.summary)}</span>}
                  </span>
                  <b className={"probe-badge " + row.status}>
                    {t(names[row.status] || "等待执行")}
                  </b>
                </li>
              ))}
            </ol>
          )}
          {job.error && (
            <p className="execution-error" role="alert">
              {t(job.error)}
            </p>
          )}
        </div>
      </article>
    </section>
  );
}
