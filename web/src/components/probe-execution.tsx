"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, send } from "@/lib/client-api";
import { localePath } from "@/presentation/localization.mjs";
import { useAuth } from "./providers";
import { ProbeProgress } from "./probe-progress";
import { trackTest } from './track';

export function ProbeExecution({
  executionId,
  locale,
  translate,
}: {
  executionId: string;
  locale: string;
  translate: (value: string) => string;
}) {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [job, setJob] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!user || loading) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      try {
        const current = await api<Record<string, any>>(
          "/tests/executions/" + encodeURIComponent(executionId) + "/",
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setJob(current);
        setError("");
        const active =
          ["queued", "running"].includes(current.status) ||
          (current.status === "cancelled" && !current.finishedAt);
        if (!active && current.reports?.length) {
          if (current.status === 'completed') trackTest('test_complete', executionId);
          // Replace the temporary execution URL, so Back returns to the form/history.
          router.replace(
            localePath(
              "/tools/api-check/reports/" +
                encodeURIComponent(current.reports[0].id) +
                "/",
              locale,
            ),
          );
        } else if (active) {
          timer = setTimeout(read, 1500);
        }
      } catch (caught) {
        if (!controller.signal.aborted) setError((caught as Error).message);
      }
    };
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [executionId, user?.id, loading, revision, locale, router]);

  if (!loading && !user) {
    const next = localePath(
      "/tools/api-check/executions/" + encodeURIComponent(executionId) + "/",
      locale,
    );
    return (
      <section className="container page">
        <div className="connection-report execution-access">
          <h1>{translate("登录后查看检测结果")}</h1>
          <p>
            {translate(
              "本次检测保存在你的账户中，登录后可继续查看进度和报告。",
            )}
          </p>
          <a
            className="cr-button cr-primary"
            href={localePath(
              "/auth/login/?next=" + encodeURIComponent(next),
              locale,
            )}
          >
            {translate("去登录 →")}
          </a>
        </div>
      </section>
    );
  }

  return (
    <>
      <ProbeProgress
        job={job || { status: error ? "failed" : "loading" }}
        locale={locale}
        translate={translate}
        cancel={async () => {
          try {
            await send(
              "/tests/executions/" +
                encodeURIComponent(executionId) +
                "/cancel/",
            );
            setJob((current) =>
              current
                ? { ...current, status: "cancelled", finishedAt: null }
                : current,
            );
            setRevision((value) => value + 1);
          } catch (caught) {
            setError((caught as Error).message);
          }
        }}
      />
      {error && (
        <div className="container">
          <div className="connection-report execution-error" role="alert">
            <p>{translate(error)}</p>
            <button
              className="cr-button"
              onClick={() => setRevision((value) => value + 1)}
            >
              {translate("重新读取")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
