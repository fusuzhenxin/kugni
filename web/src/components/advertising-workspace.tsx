"use client";
import { WorkspaceSelect } from "./workspace-select";
import { WorkspaceDatePicker } from "./workspace-date-picker";
import { ContentImageUpload } from "./content-image-upload";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, send } from "@/lib/client-api";
import { adLabels, type Advertisement } from "@/lib/advertising";
import type { AdminContext, Entity, Module, Station } from "@/lib/types";
import { AdvertisingPreview } from "./advertising-preview";
import { ErrorMessage } from "./ui";

import {
  day,
  label,
  button,
  type Ad,
  type Slot,
  type Workspace,
  type Values,
  type Mode,
  type Statistics,
} from "@/lib/advertising-admin";
import { AdvertisingOrders } from "./advertising-orders";
import { AdvertisingCalendar } from "./advertising-calendar";
import { AdvertisingStatistics } from "./advertising-statistics";

export function AdvertisingWorkspace({
  active,
  ctx,
  revision,
}: {
  active: Module;
  ctx: AdminContext;
  revision: number;
}) {
  const publisher = active.surface === "publisher";
  const campaignModule = ctx.modules.find(
    (m) => m.key === (publisher ? "p-campaigns" : "campaigns"),
  );
  const orderModule = ctx.modules.find(
    (m) => m.key === (publisher ? "p-orders" : "orders"),
  );
  const can = (key: "ad" | "order", action: string) =>
    !!(key === "ad" ? campaignModule : orderModule)?.actions.includes(action);
  const [tab, setTab] = useState(
      active.key.endsWith("orders") ? "orders" : "ads",
    ),
    [data, setData] = useState<Workspace | null>(null),
    [orders, setOrders] = useState<Entity[]>([]);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState({ q: "", position: "", status: "" }),
    [filter, setFilter] = useState(query);
  const [mode, setMode] = useState<Mode>(null),
    [values, setValues] = useState<Values>({}),
    [original, setOriginal] = useState(""),
    [formError, setFormError] = useState("");
  const [station, setStation] = useState<Station | null>(null),
    [availability, setAvailability] = useState(""),
    [month, setMonth] = useState(day().slice(0, 7));
  const [calendar, setCalendar] = useState<
    {
      date: string;
      slots: (Slot & { items: { id: string; name: string }[] })[];
    }[]
  >([]);
  const [dates, setDates] = useState({
      start: day(-29),
      end: day(1),
      id: "",
      position: "",
      traffic: "all",
    }),
    [loadedDates, setLoadedDates] = useState(dates),
    [stats, setStats] = useState<Statistics | null>(null);
  const [orderFilter, setOrderFilter] = useState("");
  const [batchResults, setBatchResults] = useState<
    { id: string; ok: boolean; error?: string }[]
  >([]);
  const dialog = useRef<HTMLDialogElement>(null),
    request = useRef(0),
    previousTarget = useRef(""),
    [discard, setDiscard] = useState(false);
  const refresh = useCallback(async () => {
    const seq = ++request.current;
    setBusy(true);
    setError("");
    try {
      if (tab === "orders") {
        const r = await api<{ items: Entity[] }>("/admin/advertising/orders/");
        if (seq === request.current) setOrders(r.items);
      } else if (tab === "calendar") {
        const r = await api<{ days: typeof calendar }>(
          "/admin/advertising/calendar/?month=" + month,
        );
        if (seq === request.current) setCalendar(r.days);
      } else if (tab === "stats") {
        const r = await api<Statistics>(
          "/admin/advertising/statistics/?" + new URLSearchParams(loadedDates),
        );
        if (seq === request.current) setStats(r);
      } else {
        const r = await api<Workspace>(
          "/admin/advertising/?" + new URLSearchParams(filter),
        );
        if (seq === request.current) setData(r);
      }
    } catch (e) {
      if (seq === request.current) setError((e as Error).message);
    } finally {
      if (seq === request.current) setBusy(false);
    }
  }, [tab, filter, month, loadedDates]);
  useEffect(() => {
    void refresh();
  }, [refresh, revision]);
  useEffect(() => {
    if (campaignModule)
      api<Workspace>("/admin/advertising/")
        .then(setData)
        .catch(() => {});
  }, [active.key]);
  useEffect(() => {
    setTab(active.key.endsWith("orders") ? "orders" : "ads");
    setSelected([]);
  }, [active.key]);
  useEffect(() => {
    if (mode) dialog.current?.showModal();
    else dialog.current?.close();
  }, [mode]);
  const open = (next: NonNullable<Mode>, initial?: Values) => {
    const v =
      initial ||
      (next.row
        ? { ...next.row }
        : {
            name: "",
            description: "",
            body: "",
            creative: "",
            target: "",
            placement: "list_top",
            start: day(),
            end: day(7),
            paused: false,
            status: publisher ? "待审核" : "投放中",
            advertiser: "",
            contact: "",
            amount: "",
          });
    setValues(v);
    setOriginal(JSON.stringify(v));
    setMode(next);
    setFormError("");
    setNotice("");
    setDiscard(false);
  };
  const close = () => {
    if (
      mode &&
      !mode.readonly &&
      ["ad", "order"].includes(mode.kind) &&
      JSON.stringify(values) !== original
    )
      setDiscard(true);
    else setMode(null);
  };
  const update = (key: string, value: unknown) =>
    setValues((v) => ({ ...v, [key]: value }));
  const previewAd = {
    ...values,
    id: label(mode?.row?.id || "preview"),
    name: label(values.name),
    target: label(values.target),
    placement: label(values.placement || "list_top"),
    start: label(values.start),
    end: label(values.end),
  } as Advertisement;
  useEffect(() => {
    if (!mode || !["ad", "order", "plan"].includes(mode.kind)) return;
    let stopped = false;
    setAvailability("");
    const targetKey = `${values.placement}:${values.target}`;
    if (previousTarget.current !== targetKey) {
      setStation(null);
      previousTarget.current = targetKey;
    }
    const timer = setTimeout(() => {
      if (!values.name || !values.target || !values.start || !values.end)
        return;
      const fields = Object.fromEntries(
        [
          "name",
          "target",
          "creative",
          "description",
          "body",
          "start",
          "end",
          "placement",
          "paused",
        ].map((k) => [k, values[k]]),
      );
      void send<{ station: Station | null }>("/admin/advertising/check/", {
        values: {
          ...fields,
          ...(mode.kind === "ad" && mode.row ? { id: mode.row.id } : {}),
        },
      })
        .then(async (result) => {
          if (stopped) return;
          setAvailability("整个档期名额可用");
          if (result.station?.slug && result.station.id !== station?.id) {
            const detail = await api<Station>(
              "/public/stations/" + result.station.slug + "/",
            );
            if (!stopped) setStation(detail);
          }
        })
        .catch((e) => {
          if (!stopped) setAvailability(e.message);
        });
    }, 400);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [mode, values]);
  const execute = async (fn: () => Promise<unknown>, success = "已保存") => {
    setBusy(true);
    setFormError("");
    setError("");
    try {
      await fn();
      setMode(null);
      setSelected([]);
      setNotice(success);
      await refresh();
    } catch (e) {
      if (mode) setFormError((e as Error).message);
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    execute(
      async () => {
        if (mode?.kind === "ad" && campaignModule) {
          const fields = new Set(campaignModule.fields.map((f) => f.key));
          const v = Object.fromEntries(
            Object.entries(values).filter(
              ([key, value]) =>
                (fields.has(key) || key === "version") &&
                (key !== "ownerId" || value !== mode.row?.ownerId),
            ),
          );
          await send(
            `/admin/records/${campaignModule.key}/${mode.row ? mode.row.id + "/" : ""}`,
            { values: v },
            mode.row ? "PATCH" : "POST",
          );
        } else if (mode?.kind === "order") {
          const fields = [
            "advertiser",
            "contact",
            "placement",
            "start",
            "end",
            "amount",
            "note",
            "name",
            "description",
            "body",
            "creative",
            "target",
            "ownerId",
            "campaignId",
          ];
          await send("/admin/advertising/orders/", {
            values: {
              ...Object.fromEntries(
                fields
                  .filter((k) => values[k] !== undefined)
                  .map((k) => [k, values[k]]),
              ),
              ...(mode.row ? { id: mode.row.id } : {}),
            },
          });
        } else if (mode?.kind === "action" && mode.row) {
          await send(`/admin/advertising/orders/${mode.row.id}/action/`, {
            action: mode.action,
            reference: values.reference || "",
            amount: label(values.amount),
            start: values.start || "",
            end: values.end || "",
          });
        } else if (mode?.kind === "plan" && mode.row) {
          await send(`/admin/advertising/orders/${mode.row.id}/action/`, {
            action: "apply",
            token: mode.token,
          });
        }
      },
      mode?.kind === "order"
        ? "订单已保存，线上投放未改变"
        : mode?.kind === "plan"
          ? "投放安排已执行"
          : "操作完成",
    );
  const bulk = (action: "pause" | "resume", ids = selected) =>
    execute(
      async () => {
        const r = await send<{
          results: { id: string; ok: boolean; error?: string }[];
        }>("/admin/advertising/bulk/", { ids, action });
        const failed = r.results.filter((r) => !r.ok);
        setBatchResults(r.results);
        setNotice(
          r.results
            .map((r) => `${r.id.slice(0, 8)}：${r.ok ? "成功" : r.error}`)
            .join("；"),
        );
        if (failed.length) {
          await refresh();
          throw new Error(
            `${r.results.length - failed.length} 条成功；${failed.map((r) => r.error).join("；")}`,
          );
        }
      },
      `${action === "pause" ? "暂停" : "恢复"}操作完成`,
    );
  const plan = async (order: Entity) => {
    setError("");
    try {
      const r = await send<{ values: Values; token: string }>(
        `/admin/advertising/orders/${order.id}/action/`,
        { action: "preview" },
      );
      open({ kind: "plan", row: order, token: r.token }, r.values);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const showStats = (id: string, range?: { start: string; end: string }) => {
    const v = { ...dates, id, ...(range?.start && range.end ? range : {}) };
    setDates(v);
    setLoadedDates(v);
    setTab("stats");
  };
  const field = (key: string, title: string, type = "text", max?: number) => (
    <label key={key}>
      {title}
      {type === "textarea" ? (
        <textarea
          value={label(values[key])}
          maxLength={max}
          onChange={(e) => update(key, e.target.value)}
          disabled={mode?.readonly || mode?.kind === "plan"}
        />
      ) : type === "date" || type === "time" ? (
        <WorkspaceDatePicker
          label={title}
          kind={type}
          value={label(values[key])}
          onChange={(next) => update(key, next)}
          disabled={mode?.readonly || mode?.kind === "plan"}
        />
      ) : (
        <input
          type={type}
          value={label(values[key])}
          maxLength={max}
          onChange={(e) => update(key, e.target.value)}
          disabled={mode?.readonly || mode?.kind === "plan"}
        />
      )}
      {max && (
        <small>
          {label(values[key]).length} / {max}
        </small>
      )}
    </label>
  );
  const positions = (
    <label>
      投放位置
      <WorkspaceSelect
        label={"投放位置"}
        value={label(values.placement || "list_top")}
        onChange={(nextValue) => update("placement", nextValue)}
        options={[
          ...(Object.entries(adLabels).map(([code, title]) => ({
            value: code,
            label: title,
          })) || []),
        ]}
        disabled={mode?.readonly || mode?.kind === "plan"}
      />
      <small>首页横幅每个档期限 1 条，单独预订。套餐共享素材及档期，分别占用名额。</small>
    </label>
  );
  const adFields = (
    <>
      {positions}
      {field("name", "广告名称 *", "text", 100)}
      {field("description", "简短介绍", "text", 100)}
      {field("body", "详细文案", "textarea", 500)}
      {field("creative", "图片地址")}
      {values.placement === "home_sponsor" && (
        <small>首页横幅建议 1050 × 420 像素。整张图铺满广告位，文字和标志请留出边距。</small>
      )}
      {!mode?.readonly && mode?.kind !== "plan" && (
        <ContentImageUpload
          label="上传广告图片"
          value={label(values.creative)}
          onChange={(url) => update("creative", url)}
          onBusyChange={setBusy}
          accept=".png,.jpg,.jpeg,.webp,.gif,.ico"
          hint={values.placement === "home_sponsor"
            ? "推荐 WebP、PNG 或 JPG，最大 2 MB。"
            : "PNG / JPG / WebP / GIF / ICO，最大 2 MB，推荐 920 × 350 像素。"}
        />
      )}
      {field("target", "跳转地址 *（保留邀请与 UTM 参数）", "url")}
      <div className="advert-split">
        {field("start", "开始日期 *", "date")}
        {field("end", "到期日期 *", "date")}
      </div>
      <small>北京时间生效；到期当天 00:00 撤下，不包含当天。</small>
    </>
  );
  return (
    <div className="advert-workspace" aria-busy={busy}>
      <div className="advert-tabs" role="tablist" aria-label="广告工作区">
        {[
          ["ads", "投放管理"],
          ["orders", "订单与收退款"],
          ["calendar", "排期日历"],
          ["stats", "效果报告"],
        ]
          .filter(([key]) =>
            key === "orders" ? !!orderModule : !!campaignModule,
          )
          .map(([key, title]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => {
                setTab(key);
                setSelected([]);
              }}
            >
              {title}
            </button>
          ))}
      </div>
      <ErrorMessage error={error} />
      {notice && (
        <div className="advert-notice" role="status">
          {notice}
        </div>
      )}
      {!!batchResults.length && (
        <details className="advert-notice">
          <summary>批量处理结果（{batchResults.length} 条）</summary>
          {batchResults.map((result) => (
            <div key={result.id}>
              {data?.items.find((row) => row.id === result.id)?.name ||
                result.id}
              ：{result.ok ? "成功" : result.error}
            </div>
          ))}
        </details>
      )}
      {tab === "ads" && (
        <>
          <div className="advert-overview">
            {["在投", "待开始", "即将到期", "已暂停", "已到期"].map((s) => (
              <div key={s} className="advert-metric">
                <span>{s}</span>
                <b>{data?.summary[s] || 0}</b>
              </div>
            ))}
          </div>
          <div className="advert-slots">
            {data?.slots.map((s) => (
              <div className="advert-slot" key={s.code}>
                <strong>{s.name}</strong>
                <b>
                  {s.remaining ?? "不限"}
                  <small>今日剩余名额</small>
                </b>
                <small>
                  已用 {s.used} / 总量 {s.capacity ?? "不限"}（含套餐）
                </small>
                {s.capacity && <progress value={s.used} max={s.capacity} />}
              </div>
            ))}
          </div>
          {!!data?.expiring.length && (
            <div className="advert-notice">
              未来 7 天到期：
              {data.expiring.map((r) => `${r.name}（${r.end}）`).join("、")}
            </div>
          )}
          <form
            className="advert-filters"
            onSubmit={(e) => {
              e.preventDefault();
              setFilter({ ...query });
              setSelected([]);
            }}
          >
            <input
              aria-label="名称或域名"
              placeholder="搜索广告名称、目标域名"
              value={query.q}
              onChange={(e) => setQuery((v) => ({ ...v, q: e.target.value }))}
            />
            <WorkspaceSelect
              label={"投放位置"}
              value={query.position}
              onChange={(nextValue) =>
                setQuery((v) => ({ ...v, position: nextValue }))
              }
              options={[
                { value: "", label: "全部位置" },
                ...(Object.entries(adLabels).map(([k, v]) => ({
                  value: k,
                  label: v,
                })) || []),
              ]}
            />
            <WorkspaceSelect
              label={"广告状态"}
              value={query.status}
              onChange={(nextValue) =>
                setQuery((v) => ({ ...v, status: nextValue }))
              }
              options={[
                { value: "", label: "全部状态" },
                ...([
                  "在投",
                  "待开始",
                  "即将到期",
                  "已暂停",
                  "已到期",
                  "草稿",
                  "待审核",
                  "已通过",
                  "已驳回",
                ].map((v) => ({ value: v, label: v })) || []),
              ]}
            />
            <button className={button}>查询</button>
            <button
              type="button"
              className={button}
              onClick={() => {
                const f = { q: "", position: "", status: "" };
                setQuery(f);
                setFilter(f);
                setSelected([]);
              }}
            >
              重置
            </button>
            {can("ad", "create") && (
              <button
                type="button"
                className="button small"
                onClick={() => open({ kind: "ad" })}
              >
                ＋ 新建广告
              </button>
            )}
          </form>
          {!!selected.length && (
            <div className="advert-toolbar">
              <span>已选择 {selected.length} 条</span>
              {can("ad", "bulkPause") && (
                <button
                  className={button}
                  onClick={() => bulk("pause")}
                  disabled={busy}
                >
                  批量暂停
                </button>
              )}
              {can("ad", "bulkResume") && (
                <button
                  className={button}
                  onClick={() => bulk("resume")}
                  disabled={busy}
                >
                  批量恢复
                </button>
              )}
            </div>
          )}
          <div className="advert-table-scroll">
            <table className="advert-table advert-campaign-table">
              <colgroup>
                <col className="campaign-check" />
                <col className="campaign-name" />
                <col className="campaign-placement" />
                <col className="campaign-dates" />
                <col className="campaign-status" />
                <col className="campaign-count" />
                <col className="campaign-count" />
                <col className="campaign-count" />
                <col className="campaign-actions" />
              </colgroup>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="全选当前广告"
                      checked={
                        !!data?.items.length &&
                        selected.length === data.items.length
                      }
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? data?.items.map((r) => r.id) || []
                            : [],
                        )
                      }
                    />
                  </th>
                  {[
                    "广告 / 目标域名",
                    "位置",
                    "档期（不含到期日）",
                    "状态",
                    "曝光",
                    "点击",
                    "点击率",
                    "操作",
                  ].map((s) => (
                    <th key={s}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data?.items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`选择 ${row.name}`}
                        checked={selected.includes(row.id)}
                        onChange={(e) =>
                          setSelected((v) =>
                            e.target.checked
                              ? [...v, row.id]
                              : v.filter((id) => id !== row.id),
                          )
                        }
                      />
                    </td>
                    <td>
                      <div className="campaign-identity">
                        {row.creative ? (
                          <img src={row.creative} alt="" />
                        ) : (
                          <span className="campaign-placeholder" aria-hidden>
                            {row.name.slice(0, 1)}
                          </span>
                        )}
                        <div className="campaign-identity-copy">
                          <b title={row.name}>{row.name}</b>
                          <small title={row.target}>
                            {label(row.domain) || row.target}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span
                        className="campaign-placement-name"
                        title={adLabels[row.placement] || row.placement}
                      >
                        {adLabels[row.placement] || row.placement}
                      </span>
                    </td>
                    <td>
                      {row.start} → {row.end}
                    </td>
                    <td>{row.displayStatus}</td>
                    <td>{row.impressions}</td>
                    <td>{row.clicks}</td>
                    <td>{row.ctr}%</td>
                    <td>
                      <div className="advert-row-actions">
                        {can("ad", "view") && (
                          <button
                            onClick={() =>
                              open({ kind: "ad", row, readonly: true })
                            }
                          >
                            预览
                          </button>
                        )}
                        {can("ad", "edit") && (
                          <button onClick={() => open({ kind: "ad", row })}>
                            编辑
                          </button>
                        )}
                        {can(
                          "ad",
                          row.paused || row.status === "已暂停"
                            ? "resume"
                            : "pause",
                        ) &&
                          ["投放中", "已暂停"].includes(row.status) && (
                            <button
                              onClick={() =>
                                bulk(
                                  row.paused || row.status === "已暂停"
                                    ? "resume"
                                    : "pause",
                                  [row.id],
                                )
                              }
                            >
                              {" "}
                              {row.paused || row.status === "已暂停"
                                ? "恢复"
                                : "暂停"}
                            </button>
                          )}
                        <button onClick={() => showStats(row.id)}>数据</button>
                        {orderModule && (
                          <button
                            onClick={() => {
                              setOrderFilter(row.id);
                              setTab("orders");
                            }}
                          >
                            关联订单
                          </button>
                        )}
                        {can("ad", "delete") && row.status !== "投放中" && (
                          <button
                            className="danger"
                            onClick={() => {
                              if (window.confirm(`确认删除“${row.name}”？`))
                                void execute(
                                  () =>
                                    send(
                                      `/admin/records/${campaignModule!.key}/${row.id}/actions/delete/`,
                                      { values: {} },
                                    ),
                                  "已删除",
                                );
                            }}
                          >
                            删除
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {!data?.items.length && (
                  <tr>
                    <td colSpan={9}>
                      暂无广告。新建后可先预览，确认位置和档期。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tab === "orders" && (
        <AdvertisingOrders
          orders={orders}
          orderFilter={orderFilter}
          setOrderFilter={setOrderFilter}
          can={can}
          open={open}
          plan={plan}
          showStats={showStats}
        />
      )}
      {tab === "calendar" && (
        <AdvertisingCalendar
          month={month}
          setMonth={setMonth}
          calendar={calendar}
        />
      )}
      {tab === "stats" && (
        <AdvertisingStatistics
          publisher={publisher}
          dates={dates}
          setDates={setDates}
          loadedDates={loadedDates}
          setLoadedDates={setLoadedDates}
          stats={stats}
        />
      )}
      <dialog
        ref={dialog}
        aria-label={mode?.kind === "plan" ? "确认投放安排" : "广告编辑与预览"}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <div className="advert-dialog-header">
          <h2>
            {discard
              ? "放弃未保存的修改？"
              : mode?.kind === "plan"
                ? "预览投放安排"
                : mode?.kind === "action"
                  ? {
                      receipt: "登记收款",
                      refund: "登记退款",
                      renew: "建立续费订单",
                      cancel: "取消订单",
                    }[mode.action || ""] || "订单操作"
                  : mode?.kind === "order"
                    ? "广告订单"
                    : mode?.readonly
                      ? "广告详情与预览"
                      : mode?.row
                        ? "编辑广告"
                        : "新建广告"}
          </h2>
          <button className={button} onClick={close}>
            关闭
          </button>
        </div>
        <div className="advert-dialog-body">
          {discard ? (
            <p>离开后这些修改不会保存。</p>
          ) : mode?.kind === "action" ? (
            <div className="advert-form">
              {["receipt", "refund"].includes(mode.action || "") &&
                field("reference", "收款 / 退款凭证编号 *")}
              {["refund", "renew"].includes(mode.action || "") &&
                field("amount", "金额（元）", "number")}
              {mode.action === "renew" && (
                <div className="advert-split">
                  {field("start", "续费开始", "date")}
                  {field("end", "续费到期（不含）", "date")}
                </div>
              )}
              <div className="advert-notice">
                此操作只登记订单及收退款记录，不会自动付款或退款，也不会直接改变线上投放。
              </div>
            </div>
          ) : (
            <div className="advert-editor">
              <div className="advert-form">
                {mode?.kind === "order" && (
                  <>
                    {field("advertiser", "广告主 *")}
                    {field("contact", "联系方式 *")}
                    {field("amount", "订单金额（元）*", "number")}
                    {!publisher && (
                      <label>
                        关联广告
                        <WorkspaceSelect
                          label={"关联广告"}
                          value={label(values.campaignId)}
                          onChange={(nextValue) => {
                            const row = data?.items.find(
                              (r) => r.id === nextValue,
                            );
                            setValues((v) => ({
                              ...v,
                              ...(row
                                ? Object.fromEntries(
                                    [
                                      "name",
                                      "description",
                                      "body",
                                      "creative",
                                      "target",
                                      "placement",
                                      "start",
                                      "end",
                                    ].map((k) => [k, row[k as keyof Ad]]),
                                  )
                                : {}),
                              campaignId: nextValue,
                            }));
                          }}
                          options={[
                            { value: "", label: "新建投放（执行时创建）" },
                            ...(data?.items.map((r) => ({
                              value: r.id,
                              label: r.name,
                            })) || []),
                          ]}
                          disabled={mode.readonly}
                        />
                      </label>
                    )}
                  </>
                )}
                {adFields}
                {mode?.kind === "ad" && (
                  <>
                    {!publisher && (
                      <label>
                        广告主账号（可选）
                        <WorkspaceSelect
                          label={"广告主账号（可选）"}
                          value={label(values.ownerId)}
                          onChange={(nextValue) => update("ownerId", nextValue)}
                          options={[
                            { value: "", label: "平台自营" },
                            ...(ctx.choices.publishers?.map((r) => ({
                              value: r.id,
                              label: r.name,
                            })) || []),
                          ]}
                          disabled={mode.readonly}
                        />
                      </label>
                    )}
                    <label className="advert-check">
                      <input
                        type="checkbox"
                        checked={!!values.paused}
                        onChange={(e) => update("paused", e.target.checked)}
                        disabled={mode.readonly}
                      />
                      暂停展示（暂停不占名额）
                    </label>
                    <label>
                      投放状态
                      <WorkspaceSelect
                        label={"投放状态"}
                        value={label(values.status)}
                        onChange={(nextValue) => update("status", nextValue)}
                        options={[
                          ...([
                            ...new Set(
                              publisher
                                ? ["草稿", "待审核", label(values.status)]
                                : [
                                    "草稿",
                                    "待审核",
                                    "投放中",
                                    "已暂停",
                                    "已结束",
                                    label(values.status),
                                  ],
                            ),
                          ]
                            .filter(Boolean)
                            .map((v) => ({ value: v, label: v })) || []),
                        ]}
                        disabled={mode.readonly}
                      />
                    </label>
                  </>
                )}
                {mode?.kind === "order" &&
                  field("note", "订单备注", "textarea")}
                {availability && (
                  <div className="advert-notice" role="status">
                    {availability}
                  </div>
                )}
                {mode?.kind === "plan" && (
                  <div className="advert-notice">
                    订单已收款，当前仅预览。点击“确认执行投放”后才会更改线上广告。执行时会再次检查完整档期。
                  </div>
                )}
                {mode?.kind === "order" &&
                  mode.readonly &&
                  Array.isArray(values.transactions) && (
                    <div>
                      <h3>收退款记录</h3>
                      {(values.transactions as Entity[]).map((t) => (
                        <p key={t.id}>
                          {t.name}：¥{Number(t.amountCents) / 100} ·{" "}
                          {label(t.reference)}
                        </p>
                      ))}
                    </div>
                  )}
              </div>
              <AdvertisingPreview ad={previewAd} station={station} />
            </div>
          )}
          <ErrorMessage error={formError} />
        </div>
        <div className="advert-dialog-footer">
          {discard ? (
            <>
              <button className={button} onClick={() => setDiscard(false)}>
                继续编辑
              </button>
              <button className="button small" onClick={() => setMode(null)}>
                放弃修改
              </button>
            </>
          ) : (
            <>
              <button className={button} onClick={close}>
                {mode?.readonly ? "关闭" : "取消"}
              </button>
              {!mode?.readonly && (
                <button className="button small" onClick={save} disabled={busy}>
                  {busy
                    ? "处理中…"
                    : mode?.kind === "plan"
                      ? "确认执行投放"
                      : mode?.kind === "action"
                        ? "确认登记"
                        : "保存"}
                </button>
              )}
            </>
          )}
        </div>
      </dialog>
    </div>
  );
}
