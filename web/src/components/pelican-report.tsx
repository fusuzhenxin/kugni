"use client";
import { useState } from "react";
import { localePath } from "@/presentation/localization.mjs";
import { AnimationPreview } from "./station-test-dialog";

export function PelicanReport({
  record,
  token,
  locale,
  t,
}: {
  record: Record<string, any>;
  token: string;
  locale: string;
  t: (text: string) => string;
}) {
  const [preview, setPreview] = useState(false);
  const e = record.evidence || {};
  const source =
    "/api/v1/public/reports/" + encodeURIComponent(record.id) + "/artwork/";
  const query = new URLSearchParams({
    animated: "false",
    ...(token ? { token } : {}),
  });
  return (
    <article className="container page pelican-report-page">
      <header>
        <div>
          <p>KUGNI · {t("检测报告")}</p>
          <h1>{t("鹈鹕测试")}</h1>
          <code>{record.model}</code>
        </div>
        <div className="pelican-report-actions">
          <button type="button" data-report-action="link">
            {t("复制链接")}
          </button>
          <button type="button" data-report-action="export">
            {t("下载 JSON")}
          </button>
          <a href={localePath("/tools/api-check/", locale)}>
            {t("前往检测中心")}
          </a>
        </div>
      </header>
      <p>
        {t(
          "固定任务绘制鹈鹕骑自行车，每轮使用新校验码。缩略图为静态画面，点击查看动画；仅记录动画声明和校验码，不自动评判画面质量。",
        )}
      </p>
      {e.success ? (
        <div className="pelican-report-artwork">
          <iframe
            src={source + "?" + query}
            sandbox=""
            title={t("鹈鹕静态画面")}
            referrerPolicy="no-referrer"
            tabIndex={-1}
          />
          <button type="button" onClick={() => setPreview(true)}>
            {t("查看鹈鹕动画")} ▷
          </button>
        </div>
      ) : (
        <div className="station-tests-empty">
          <h2>{t("本轮未生成有效画面")}</h2>
          <p>{t(e.error || "请求失败")}</p>
        </div>
      )}
      <div className="pelican-report-facts">
        <span>{t(e.animationDetected ? "有动画声明" : "未见动画声明")}</span>
        <span>{t(e.codePresent ? "检出校验码" : "未见校验码")}</span>
        {e.elapsedMs != null ? (
          <span>
            {t("耗时")} {Math.round(e.elapsedMs / 1000)}s
          </span>
        ) : null}
      </div>
      <p>{t("画面由本轮模型生成，不代表模型身份鉴定。")}</p>
      {preview ? (
        <AnimationPreview
          src={
            source +
            "?" +
            new URLSearchParams({
              ...Object.fromEntries(query),
              animated: "true",
            })
          }
          title={record.model + " · " + t("鹈鹕测试")}
          t={t}
          close={() => setPreview(false)}
        />
      ) : null}
    </article>
  );
}
