"use client";
import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client-api";
import { localePath } from "@/presentation/localization.mjs";
import { modelBrandIcon } from "@/presentation/model-catalog.mjs";

interface Models {
  items: { id: string }[];
  total: number;
  modelCount: number | null;
  known: boolean;
  modelCatalogUpdatedAt: string;
}
const cached = new Map<string, { until: number; result: Promise<Models> }>();
function load(slug: string, query: string, page: number) {
  const key = `${slug}:${query}:${page}`;
  const hit = cached.get(key);
  if (hit && hit.until > Date.now()) return hit.result;
  if (cached.size >= 100) cached.delete(cached.keys().next().value!);
  const result = api<Models>(
    `/public/stations/${encodeURIComponent(slug)}/models/?page_size=32&page=${page}&q=${encodeURIComponent(query)}`,
  ).catch((error) => {
    cached.delete(key);
    throw error;
  });
  cached.set(key, { until: Date.now() + 180000, result });
  return result;
}

export function StationModelPanel({
  slug,
  name,
  locale,
  revision,
  host,
  close,
}: {
  slug: string;
  name: string;
  locale: string;
  revision: string;
  host: RefObject<HTMLDivElement | null>;
  close: () => void;
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<Models | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const en = locale === "en";
  const updatedAt = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? value
      : new Date(
          /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + "Z",
        ).toLocaleString(en ? "en-GB" : "zh-CN", {
          timeZone: "Asia/Shanghai",
          dateStyle: "short",
          timeStyle: "short",
          hour12: false,
        });
  useEffect(() => {
    setSlot(
      host.current?.querySelector<HTMLElement>(
        `[data-station-model-panel="${CSS.escape(slug)}"]`,
      ) || null,
    );
  }, [slug, revision, host]);
  useEffect(() => {
    if (!slot) return;
    const scroller = slot.closest<HTMLElement>(".table-wrap");
    if (scroller) scroller.scrollLeft = 0;
    slot.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [slot]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    load(slug, query, page)
      .then((result) => {
        if (!active) return;
        setData((previous) =>
          page === 1
            ? result
            : {
                ...result,
                items: [...(previous?.items || []), ...result.items],
              },
        );
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, query, page, retry]);
  if (!slot) return null;
  return createPortal(
    <section
      className="station-model-browser"
      aria-label={en ? `${name} models` : `${name} 支持的模型`}
    >
      <header>
        <div>
          <strong>{en ? "Supported models" : "支持的模型"}</strong>
          <span>
            {data?.known
              ? en
                ? `${data.modelCount} exact model IDs`
                : `已同步 ${data.modelCount} 个具体型号`
              : name}
          </span>
        </div>
        <div>
          <a href={localePath(`/stations/${slug}/#models-heading`, locale)}>
            {en ? "Models and pricing" : "查看模型与报价"} ↗
          </a>
          <button
            type="button"
            onClick={close}
            aria-label={en ? "Collapse models" : "收起模型列表"}
          >
            ×
          </button>
        </div>
      </header>
      <form
        className="station-model-search"
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (query !== input.trim()) {
            setData(null);
            setQuery(input.trim());
            setPage(1);
          }
        }}
      >
        <input
          aria-label={en ? "Search model IDs" : "搜索具体型号"}
          placeholder={en ? "Search model IDs" : "搜索具体型号，如 GPT、Claude"}
          value={input}
          maxLength={180}
          onChange={(event) => setInput(event.target.value)}
        />
        <button type="submit">{en ? "Search" : "查询"}</button>
      </form>
      {error && (
        <p className="station-model-error" role="alert">
          {en ? "Could not load models." : "型号加载失败。"}{" "}
          <button type="button" onClick={() => setRetry((value) => value + 1)}>
            {en ? "Retry" : "重试"}
          </button>
        </p>
      )}
      <div className="station-model-chips">
        {data?.items.map((model) => (
          <a
            key={model.id}
            href={localePath(
              `/pricing/?model=${encodeURIComponent(model.id)}`,
              locale,
            )}
          >
            <span
              aria-hidden="true"
              dangerouslySetInnerHTML={{
                __html: modelBrandIcon(model.id) || "",
              }}
            />
            <span>{model.id}</span>
          </a>
        ))}
      </div>
      {loading && (
        <p className="station-model-loading" role="status">
          <span aria-hidden="true" />
          {en ? "Loading models…" : "正在加载具体型号…"}
        </p>
      )}
      {!loading && !error && !data?.items.length && (
        <p className="station-model-empty">
          {data?.known
            ? en
              ? "No matching model IDs."
              : "没有匹配的具体型号。"
            : en
              ? "Exact model IDs have not been synced. Brand icons describe ecosystems only."
              : "尚未同步具体型号，品牌图标仅表示支持的模型生态。"}
        </p>
      )}
      {data && (
        <footer>
          <span>
            {data.known ? `${data.items.length} / ${data.total}` : ""}
            {data.modelCatalogUpdatedAt
              ? ` · ${en ? "Updated" : "更新于"} ${updatedAt(data.modelCatalogUpdatedAt)}`
              : ""}
          </span>
          {data.items.length < data.total && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setLoading(true);
                setPage((value) => value + 1);
              }}
            >
              {en ? "Show more models" : "查看更多型号"} →
            </button>
          )}
        </footer>
      )}
    </section>,
    slot,
  );
}
