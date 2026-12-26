"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, send } from "@/lib/client-api";
import { dateText, type Entity } from "@/lib/types";
import { ErrorMessage, Icon, Status } from "./ui";

type Target = {
  model: string;
  keyName: string;
  protocol: string;
  stationName?: string;
  items: string[];
};
type Sample = {
  elapsedMs?: number;
  reportedModel?: string;
  title?: string;
  prompt?: string;
  correct?: boolean;
  accepted?: boolean;
  error?: string;
  answer?: string;
  text?: string;
  count?: number;
  expectedCount?: number;
};
type Evidence = {
  success?: boolean;
  requestCount?: number;
  elapsedMs?: number;
  error?: string;
  conclusion?: string;
  checks?: { id: string; label: string; status: string; summary: string }[];
  samples?: Sample[];
};
type Result = Entity & {
  type: string;
  modelId: string;
  score: number | null;
  evidence: Evidence;
  routing?: Target | null;
  visibility: string;
};
type Execution = Entity & {
  completed: number;
  total: number;
  targets: Target[];
  reports: Result[];
  reportsAvailable: boolean;
  updated: string;
  startedAt?: string;
  finishedAt?: string;
  trigger: string;
  operator: string;
  error?: string;
  settings: { publishPolicy?: string };
  liveProgress?: {
    completed?: number;
    total?: number;
    model?: string;
    label?: string;
    phase?: string;
    stream?: {
      phase?: string;
      receivedChars?: number;
      timeoutSeconds?: number;
    };
  };
};
const active = (status: string) => ["queued", "running"].includes(status);
const labels: Record<string, string> = {
  pass: "通过",
  warn: "留意",
  fail: "未通过",
  error: "异常",
  skip: "不支持",
  stop: "未完成",
};
const streamPhases: Record<string, string> = {
  connecting: "正在连接接口",
  waiting_first_text: "等待模型输出",
  receiving: "正在接收输出",
};
const seconds = (ms: number | undefined) =>
  typeof ms === "number" && Number.isFinite(ms)
    ? `${(ms / 1000).toFixed(1)} 秒`
    : "未记录";

export function ExecutionDetail({
  initial,
  reportActions,
  onChanged,
}: {
  initial: Entity;
  reportActions: string[];
  onChanged: () => Promise<void>;
}) {
  const [job, setJob] = useState(initial as Execution);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{
    id: string;
    action: "approve" | "reject";
  } | null>(null);
  const [note, setNote] = useState("");
  const mounted = useRef(true),
    pending = useRef(false);
  const reload = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    try {
      const next = await api<Execution>(
        `/admin/records/executions/${initial.id}/`,
      );
      if (mounted.current) {
        setJob(next);
        setError("");
      }
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      pending.current = false;
    }
  }, [initial.id]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!active(job.status)) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void reload();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [job.status, reload]);
  const approve = async () => {
    if (!review) return;
    setBusy(true);
    try {
      await send(
        `/admin/records/reports/${review.id}/actions/${review.action}/`,
        { values: { reviewNote: note } },
      );
      setReview(null);
      setNote("");
      await reload();
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const reports = job.reports || [];
  const requestCounts = reports.map((r) => r.evidence.requestCount);
  const requests = reports.reduce<number>(
    (sum, r) =>
      sum + (r.evidence.requestCount ?? r.evidence.samples?.length ?? 0),
    0,
  );
  const allCountsKnown =
    reports.length > 0 && requestCounts.every((n) => typeof n === "number");
  const percent = job.total
    ? Math.min(100, (job.completed / job.total) * 100)
    : 0;
  return (
    <div className="execution-detail">
      <div className="execution-statusbar">
        <Status value={job.status} />
        <strong>
          {job.completed} / {job.total} 已完成
        </strong>
        <button className="button secondary small" onClick={reload}>
          <Icon name="activity" size={15} />
          刷新
        </button>
      </div>
      <progress
        className="execution-progress"
        max={100}
        value={percent}
        aria-label="执行进度"
      />
      <p className="execution-meta">
        {job.trigger} · {job.operator} · {dateText(job.updated)} · 北京时间
      </p>
      <div className="execution-metrics">
        <div>
          <span>请求次数</span>
          <strong>
            {reports.length
              ? `${allCountsKnown ? "" : "至少 "}${requests}`
              : "—"}
          </strong>
        </div>
        <div>
          <span>执行耗时</span>
          <strong>
            {job.startedAt && job.finishedAt
              ? seconds(
                  Date.parse(
                    job.finishedAt + (job.finishedAt.endsWith("Z") ? "" : "Z"),
                  ) -
                    Date.parse(
                      job.startedAt + (job.startedAt.endsWith("Z") ? "" : "Z"),
                    ),
                )
              : active(job.status)
                ? "执行中"
                : "未记录"}
          </strong>
        </div>
        <div>
          <span>报告策略</span>
          <strong>{job.settings?.publishPolicy || "未记录"}</strong>
        </div>
      </div>
      {active(job.status) && (
        <p className="execution-live">
          <Icon name="activity" size={16} />每 3 秒自动更新
          {job.liveProgress?.model ? ` · ${job.liveProgress.model}` : ""}
          {job.liveProgress?.total
            ? ` · 当前项目 ${job.liveProgress.completed ?? 0} / ${job.liveProgress.total}`
            : ""}
          {job.liveProgress?.stream?.phase
            ? ` · ${streamPhases[job.liveProgress.stream.phase] || "正在执行"}`
            : ""}
          {job.liveProgress?.stream?.receivedChars
            ? ` · 已接收 ${job.liveProgress.stream.receivedChars} 字符`
            : ""}
        </p>
      )}
      {job.error && <p className="execution-error">{job.error}</p>}
      <section aria-label="模型与 Key 匹配">
        <h3>
          本次模型与 Key 匹配 <small>{job.targets.length} 个目标</small>
        </h3>
        <div className="execution-table-scroll">
          <table>
            <thead>
              <tr>
                <th>模型 / 站点</th>
                <th>本次匹配的 Key</th>
                <th>检测项目 / 协议</th>
              </tr>
            </thead>
            <tbody>
              {job.targets.map((t, i) => (
                <tr key={i}>
                  <td>
                    <strong>{t.model}</strong>
                    <small>{t.stationName}</small>
                  </td>
                  <td>{t.keyName}</td>
                  <td>
                    {t.items.join("、")}
                    <small>{t.protocol}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!job.targets.length && (
          <p className="muted">此任务没有保存模型与 Key 的匹配记录。</p>
        )}
      </section>
      <section aria-label="执行结果">
        <div className="execution-section-heading">
          <h3>
            检测结果 <small>{reports.length} 份报告</small>
          </h3>
          {reportActions.includes("view") && (
            <a
              className="text-link"
              href={`/admin/tests/reports/?execution_id=${encodeURIComponent(job.id)}`}
            >
              管理本次报告 →
            </a>
          )}
        </div>
        {!job.reportsAvailable ? (
          <p className="muted">当前角色无权查看测试报告。</p>
        ) : !reports.length ? (
          <div className="execution-empty">
            <Icon name="file" size={24} />
            <p>
              {active(job.status)
                ? "任务完成首个项目后，结果会自动出现在这里。"
                : "此次执行没有生成报告。"}
            </p>
          </div>
        ) : (
          reports.map((r, i) => (
            <details
              className="execution-result-card"
              key={r.id}
              open={i === 0}
            >
              <summary>
                <Icon name="chevron" size={15} />
                <span
                  className={`execution-check-status ${r.evidence.success ? "pass" : "fail"}`}
                >
                  {r.evidence.success ? "已响应" : "未完成"}
                </span>
                <strong>{r.modelId}</strong>
                <span>{r.type}</span>
                <b>{r.score == null ? "未评分" : `${r.score} 分`}</b>
              </summary>
              <div className="execution-result-body">
                <div className="execution-result-meta">
                  <span>
                    匹配 Key：
                    <b>{r.routing?.keyName || "历史记录未记录 Key"}</b>
                  </span>
                  <span>
                    请求：<b>{r.evidence.requestCount ?? "未记录"}</b>
                  </span>
                  <span>
                    检测耗时：<b>{seconds(r.evidence.elapsedMs)}</b>
                  </span>
                  <span>
                    报告审核：
                    <Status value={r.status} />
                  </span>
                </div>
                {r.evidence.error && (
                  <p className="execution-error">{r.evidence.error}</p>
                )}
                {r.evidence.conclusion && <p>{r.evidence.conclusion}</p>}
                {r.type === "鹈鹕测试" && r.evidence.success ? (
                  <iframe
                    className="execution-pelican-preview"
                    src={`/api/v1/public/reports/${encodeURIComponent(r.id)}/artwork/`}
                    sandbox=""
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    title="鹈鹕测试画面预览"
                  />
                ) : null}
                {r.evidence.checks?.length ? (
                  <div className="execution-table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>测试项</th>
                          <th>结果</th>
                          <th>说明</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.evidence.checks.map((c) => (
                          <tr key={c.id}>
                            <td>{c.label}</td>
                            <td>
                              <span
                                className={`execution-check-status ${c.status}`}
                              >
                                {labels[c.status] || c.status}
                              </span>
                            </td>
                            <td>{c.summary}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                {r.evidence.samples?.length ? (
                  <details className="execution-samples">
                    <summary>
                      查看 {r.evidence.samples.length} 条实际响应证据
                    </summary>
                    {r.evidence.samples.map((s, n) => (
                      <div key={n}>
                        <strong>{s.title || `样本 ${n + 1}`}</strong>
                        <span>
                          {seconds(s.elapsedMs)}
                          {s.correct === true
                            ? " · 回答正确"
                            : s.correct === false
                              ? " · 回答错误"
                              : ""}
                        </span>
                        <pre>
                          {s.error ||
                            s.text ||
                            s.answer ||
                            JSON.stringify(s, null, 2)}
                        </pre>
                      </div>
                    ))}
                  </details>
                ) : null}
                <div className="execution-report-actions">
                  {reportActions.includes("approve") &&
                    ["待审核", "已驳回"].includes(r.status) && (
                      <button
                        className="button small"
                        onClick={() => {
                          setReview({ id: r.id, action: "approve" });
                          setNote("");
                        }}
                      >
                        审核通过
                      </button>
                    )}
                  {reportActions.includes("reject") &&
                    r.status === "待审核" && (
                      <button
                        className="button secondary small"
                        onClick={() => {
                          setReview({ id: r.id, action: "reject" });
                          setNote("");
                        }}
                      >
                        驳回报告
                      </button>
                    )}
                  {r.status === "已通过" && r.visibility === "公开可见" && (
                    <a
                      className="button secondary small"
                      target="_blank"
                      rel="noopener noreferrer"
                      href={`/tools/api-check/reports/${encodeURIComponent(r.id)}/`}
                    >
                      查看公开报告 ↗
                    </a>
                  )}
                </div>
                {review?.id === r.id && (
                  <div className="execution-review">
                    <p>
                      {review.action === "approve"
                        ? "确认审核通过并公开这份报告？"
                        : "填写驳回原因后确认，报告将保持内部可见。"}
                    </p>
                    {review.action === "reject" && (
                      <label>
                        驳回原因
                        <textarea
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          rows={2}
                        />
                      </label>
                    )}
                    <div>
                      <button
                        className="button small"
                        disabled={
                          busy || (review.action === "reject" && !note.trim())
                        }
                        onClick={approve}
                      >
                        {busy ? "处理中…" : "确认审核"}
                      </button>
                      <button
                        className="button secondary small"
                        disabled={busy}
                        onClick={() => setReview(null)}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </details>
          ))
        )}
      </section>
      <ErrorMessage error={error} />
    </div>
  );
}
