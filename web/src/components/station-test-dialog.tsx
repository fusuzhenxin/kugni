"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { api } from "@/lib/client-api";
import { localePath } from "@/presentation/localization.mjs";
import type { Station } from "@/lib/types";
import type {
  StationTestHistory,
  StationTestItem,
  StationTestKind,
} from "@/lib/station-test-types";

type Translate = (text: string) => string;
const stateNames = {
  match: "一致",
  different: "候选不同",
  uncertain: "待判断",
  uncalibrated: "未校准",
  insufficient: "样本不足",
  failed: "请求失败",
  generated: "已生成",
};
const pct = (value?: number | null) =>
  value == null ? "—" : (value * 100).toFixed(1).replace(/\.0$/, "") + "%";
const stamp = (date: string, locale: string) =>
  new Date(
    /(?:Z|[+-]\d{2}:\d{2})$/.test(date) ? date : date + "Z",
  ).toLocaleString(locale === "en" ? "en-GB" : "zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

function useModal(
  ref: RefObject<HTMLDialogElement | null>,
  fallback?: () => HTMLElement | null,
) {
  const previous = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const node = ref.current!;
    previous.current ||= document.activeElement as HTMLElement;
    node.showModal();
    return () => {
      node.close();
      queueMicrotask(() => {
        // A development Strict Mode remount keeps the same dialog connected.
        if (node.isConnected) return;
        const target = previous.current?.isConnected
          ? previous.current
          : fallback?.();
        target?.focus();
      });
    };
  }, []);
}

function CloseButton({ close, t }: { close: () => void; t: Translate }) {
  return (
    <button
      type="button"
      className="station-tests-close"
      onClick={close}
      aria-label={t("关闭检测记录")}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m6 6 12 12M18 6 6 18" />
      </svg>
    </button>
  );
}

export function AnimationPreview({
  src,
  title,
  t,
  close,
}: {
  src: string;
  title: string;
  t: Translate;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useModal(ref);
  return (
    <dialog
      ref={ref}
      className="station-art-preview"
      aria-labelledby="station-art-title"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) close();
      }}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <header>
        <h2 id="station-art-title">{title}</h2>
        <CloseButton close={close} t={t} />
      </header>
      <iframe
        src={src}
        sandbox=""
        referrerPolicy="no-referrer"
        title={t("鹈鹕动画画面")}
        className="station-art-frame"
      />
      <p>{t("画面由本轮模型生成，不代表模型身份鉴定。")}</p>
    </dialog>
  );
}

function FingerprintCard({
  item,
  t,
  locale,
}: {
  item: StationTestItem;
  t: Translate;
  locale: string;
}) {
  const fp = item.fingerprint;
  return (
    <article className="station-fingerprint-card">
      <header>
        <time dateTime={item.date}>{stamp(item.date, locale)}</time>
        <span className={"station-test-badge is-" + item.state}>
          {t(stateNames[item.state])}
        </span>
      </header>
      <div className="station-fingerprint-prediction">
        <span>{t("库内最接近")}</span>
        <strong>
          {fp?.predictionName || fp?.prediction || t("暂无有效候选")}
        </strong>
        <b>{pct(fp?.probability)}</b>
      </div>
      <p className="station-fingerprint-declared">
        {t("声明模型")} <code>{item.model}</code>
      </p>
      <div className="station-fingerprint-candidates">
        {(fp?.candidates || []).slice(0, 3).map((candidate) => (
          <div key={candidate.model}>
            <code title={candidate.name || candidate.model}>
              {candidate.name || candidate.model}
            </code>
            <span
              className="station-candidate-track"
              role="meter"
              aria-label={candidate.name || candidate.model}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={(candidate.probability || 0) * 100}
            >
              <i style={{ width: `${(candidate.probability ?? 0) * 100}%` }} />
            </span>
            <span>{pct(candidate.probability)}</span>
          </div>
        ))}
      </div>
      <footer>
        <span>
          {t("有效回答")} {fp?.usedOutputs ?? 0}/3
          {fp?.bank?.models ? (
            <>
              {" "}
              · {t("指纹库")} {fp.bank.models} {t("个型号")}
            </>
          ) : null}
        </span>
        <a href={localePath(item.href, locale)}>{t("完整报告")} ↗</a>
      </footer>
    </article>
  );
}

export function StationTestDialog({
  station,
  initialKind,
  initialFamily,
  locale,
  t,
  close,
}: {
  station: Station;
  initialKind: StationTestKind;
  initialFamily: string;
  locale: string;
  t: Translate;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLDetailsElement>(null);
  const [kind, setKind] = useState(initialKind);
  const [family, setFamily] = useState(initialFamily);
  const [selection, setSelection] = useState<{ model: string; group: string }>({
    model: "",
    group: "",
  });
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<StationTestHistory | null>(null);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<StationTestItem | null>(null);
  const families = [
    ...new Set([
      "GPT",
      "Claude",
      ...(station.modelTests || []).map((row) => row.family),
    ]),
  ];
  useModal(dialog, () =>
    document.querySelector<HTMLElement>(
      `[data-station-tests="${CSS.escape(station.slug)}"][data-test-kind="${initialKind}"][data-test-family="${CSS.escape(initialFamily)}"]`,
    ),
  );
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError("");
    const query = new URLSearchParams({
      kind,
      family,
      page: String(page),
      ...selection,
    });
    api<StationTestHistory>(
      "/public/stations/" +
        encodeURIComponent(station.slug) +
        "/model-tests/?" +
        query,
      { signal: controller.signal },
    )
      .then((value) => {
        if (controller.signal.aborted) return;
        if (value.total > 0 && !value.items.length && page > 1) setPage(1);
        else setData(value);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(caught.message);
      });
    return () => controller.abort();
  }, [
    station.slug,
    kind,
    family,
    selection.model,
    selection.group,
    page,
    revision,
  ]);
  const changeFamily = (value: string) => {
    setFamily(value);
    setSelection({ model: "", group: "" });
    setPage(1);
  };
  const matches =
    data?.items.filter((item) => item.state === "match").length || 0;
  return (
    <dialog
      ref={dialog}
      className="station-test-dialog"
      aria-labelledby="station-tests-title"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) close();
      }}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <header className="station-tests-heading">
        <div>
          <span className="station-tests-eyebrow">KUGNI · {t("公开实测")}</span>
          <h2 id="station-tests-title">{station.name}</h2>
          <p>{t("仅展示审核通过的公开报告，按型号与分组分别记录。")}</p>
        </div>
        <CloseButton close={close} t={t} />
      </header>
      <div className="station-tests-filters">
        <nav aria-label={t("模型家族")} className="station-tests-families">
          {families.map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={value === family}
              className={value === family ? "active" : ""}
              onClick={() => changeFamily(value)}
            >
              {value}
            </button>
          ))}
        </nav>
        <details
          className="station-tests-picker"
          ref={picker}
          onKeyDown={(event) => {
            const menu = picker.current!;
            if (event.key === "Escape" && menu.open) {
              event.preventDefault();
              event.stopPropagation();
              menu.open = false;
              menu.querySelector("summary")?.focus();
            } else if (
              ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
            ) {
              event.preventDefault();
              menu.open = true;
              const options = Array.from(
                menu.querySelectorAll<HTMLButtonElement>('[role="option"]'),
              );
              const index = options.indexOf(
                document.activeElement as HTMLButtonElement,
              );
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? options.length - 1
                    : event.key === "ArrowDown"
                      ? (index + 1) % options.length
                      : index < 0
                        ? options.length - 1
                        : (index + options.length - 1) % options.length;
              options[next]?.focus();
            }
          }}
        >
          <summary>
            {data?.model || t("选择检测型号")} <span aria-hidden="true">⌄</span>
          </summary>
          <div role="listbox" aria-label={t("型号与分组")}>
            {data?.models.length ? (
              data.models.map((option) => (
                <button
                  type="button"
                  key={option.model + "\0" + option.group}
                  role="option"
                  aria-selected={
                    option.model === data.model && option.group === data.group
                  }
                  onClick={() => {
                    setSelection(option);
                    setPage(1);
                    if (picker.current) picker.current.open = false;
                  }}
                >
                  <strong>{option.model}</strong>
                  <small>{option.group || t("分组未记录")}</small>
                </button>
              ))
            ) : (
              <p>{t("暂无公开记录")}</p>
            )}
          </div>
        </details>
      </div>
      <nav className="station-tests-tabs" aria-label={t("检测项目")}>
        {(
          [
            ["fingerprint", "模型指纹"],
            ["pelican", "鹈鹕测试"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            className={kind === value ? "active" : ""}
            onClick={() => {
              setKind(value);
              setPage(1);
            }}
          >
            {t(label)}
          </button>
        ))}
      </nav>
      <div className="station-tests-scroll" aria-busy={!data && !error}>
        <p className="station-tests-method">
          {kind === "fingerprint"
            ? t(
                "对照 ModelTrace 统计库中的数字回答特征。绿色表示本轮最接近声明型号，其他候选或样本不足分别标记；相对概率仅供参考，不能单独证明模型身份。",
              )
            : t(
                "固定任务绘制鹈鹕骑自行车，每轮使用新校验码。缩略图为静态画面，点击查看动画；仅记录动画声明和校验码，不自动评判画面质量。",
              )}
        </p>
        {error ? (
          <div className="station-tests-empty" role="alert">
            <h3>{t("暂时无法读取检测记录")}</h3>
            <p>{t(error)}</p>
            <button
              type="button"
              onClick={() => {
                setSelection({ model: "", group: "" });
                setPage(1);
                setRevision((value) => value + 1);
              }}
            >
              {t("重试")}
            </button>
          </div>
        ) : !data ? (
          <div className="station-tests-loading" role="status">
            <i />
            {t("正在读取公开检测记录")}
          </div>
        ) : !data.items.length ? (
          <div className="station-tests-empty">
            <span aria-hidden="true">◎</span>
            <h3>{t("暂无公开检测记录")}</h3>
            <p>{t("该型号完成检测并审核公开后，会在这里展示真实历史结果。")}</p>
            <a href={localePath("/tools/api-check/", locale)}>
              {t("前往检测中心")} →
            </a>
          </div>
        ) : (
          <>
            <div className="station-tests-overview">
              <strong>{data.model}</strong>
              <span>{data.group || t("分组未记录")}</span>
              <small>
                {t("本页")} {data.items.length} {t("条记录")}
                {kind === "fingerprint" ? (
                  <>
                    {" "}
                    · {t("一致")} {matches}/{data.items.length}
                  </>
                ) : null}
              </small>
            </div>
            {kind === "fingerprint" ? (
              <div className="station-fingerprint-history">
                {data.items.map((item) => (
                  <FingerprintCard
                    key={item.id}
                    item={item}
                    t={t}
                    locale={locale}
                  />
                ))}
              </div>
            ) : (
              <div className="station-pelican-grid">
                {data.items.map((item) => (
                  <article className="station-pelican-card" key={item.id}>
                    <div className="station-pelican-image">
                      {item.artworkUrl ? (
                        <>
                          <iframe
                            src={item.artworkUrl + "?animated=false"}
                            sandbox=""
                            title={t("鹈鹕静态画面")}
                            loading="lazy"
                            tabIndex={-1}
                            referrerPolicy="no-referrer"
                          />
                          <button
                            type="button"
                            onClick={() => setPreview(item)}
                            aria-label={
                              t("查看鹈鹕动画") +
                              " · " +
                              stamp(item.date, locale)
                            }
                          >
                            <span aria-hidden="true">▷</span>
                          </button>
                        </>
                      ) : (
                        <span className="station-pelican-failed">
                          {t("本轮未生成有效画面")}
                        </span>
                      )}
                    </div>
                    <div className="station-pelican-caption">
                      <time dateTime={item.date}>
                        {stamp(item.date, locale)}
                      </time>
                      {item.elapsedMs != null ? (
                        <span>
                          {t("耗时")} {Math.round(item.elapsedMs / 1000)}s
                        </span>
                      ) : null}
                      <div>
                        <span
                          className={
                            "station-test-badge " +
                            (item.animationDetected
                              ? "is-match"
                              : "is-insufficient")
                          }
                        >
                          {t(
                            item.animationDetected
                              ? "有动画声明"
                              : "未见动画声明",
                          )}
                        </span>
                        <span
                          className={
                            "station-test-badge " +
                            (item.codePresent ? "is-match" : "is-different")
                          }
                        >
                          {t(item.codePresent ? "检出校验码" : "未见校验码")}
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
            <nav
              className="station-tests-pagination"
              aria-label={t("检测记录分页")}
            >
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                {t("上一页")}
              </button>
              <span>
                {page} / {Math.ceil(data.total / data.pageSize)}
              </span>
              <button
                type="button"
                disabled={page * data.pageSize >= data.total}
                onClick={() => setPage(page + 1)}
              >
                {t("下一页")}
              </button>
            </nav>
          </>
        )}
      </div>
      <footer className="station-tests-footer">
        <span>{t("时间按当前设备时区显示")}</span>
        <a href={localePath("/stations/" + station.slug + "/", locale)}>
          {t("查看站点资料")} ↗
        </a>
      </footer>
      {preview?.artworkUrl ? (
        <AnimationPreview
          src={preview.artworkUrl + "?animated=true"}
          title={preview.model + " · " + t("鹈鹕测试")}
          t={t}
          close={() => setPreview(null)}
        />
      ) : null}
    </dialog>
  );
}
