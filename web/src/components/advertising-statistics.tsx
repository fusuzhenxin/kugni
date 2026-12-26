"use client";
import { WorkspaceSelect } from "./workspace-select";
import { WorkspaceDatePicker } from "./workspace-date-picker";
import type { Dispatch, SetStateAction } from "react";
import { adLabels } from "@/lib/advertising";
import {
  day,
  button,
  type Statistics,
  type StatsQuery,
} from "@/lib/advertising-admin";
export function AdvertisingStatistics({
  publisher,
  dates,
  setDates,
  loadedDates,
  setLoadedDates,
  stats,
}: {
  publisher: boolean;
  dates: StatsQuery;
  setDates: Dispatch<SetStateAction<StatsQuery>>;
  loadedDates: StatsQuery;
  setLoadedDates: Dispatch<SetStateAction<StatsQuery>>;
  stats: Statistics | null;
}) {
  return (
    <>
      <form
        className="advert-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setLoadedDates({ ...dates });
        }}
      >
        <label>
          开始{" "}
          <WorkspaceDatePicker
            label="开始日期"
            value={dates.start}
            onChange={(next) => setDates((v) => ({ ...v, start: next }))}
          />
        </label>
        <label>
          截至（不含）{" "}
          <WorkspaceDatePicker
            label="截至日期（不含）"
            value={dates.end}
            onChange={(next) => setDates((v) => ({ ...v, end: next }))}
          />
        </label>
        <WorkspaceSelect
          label={"统计位置"}
          value={dates.position}
          onChange={(nextValue) =>
            setDates((v) => ({ ...v, position: nextValue }))
          }
          options={[
            { value: "", label: "全部入口" },
            ...(Object.entries(adLabels)
              .slice(0, 4)
              .map(([k, v]) => ({ value: k, label: v })) || []),
            { value: "directory", label: "普通收录入口" },
          ]}
        />
        {!publisher && (
          <WorkspaceSelect
            label={"流量类型"}
            value={dates.traffic}
            onChange={(nextValue) =>
              setDates((v) => ({ ...v, traffic: nextValue }))
            }
            options={[
              { value: "all", label: "全部流量" },
              { value: "human", label: "过滤自动化流量" },
              { value: "automated", label: "仅自动化流量" },
            ]}
          />
        )}
        <button className={button}>查询</button>
        <button
          type="button"
          className={button}
          onClick={() => {
            const d = {
              start: day(-29),
              end: day(1),
              id: "",
              position: "",
              traffic: "all",
            };
            setDates(d);
            setLoadedDates(d);
          }}
        >
          重置
        </button>
      </form>
      <div className="advert-toolbar">
        <a
          className={button}
          href={
            "/api/v1/admin/advertising/statistics/?" +
            new URLSearchParams({ ...loadedDates, export: "true" })
          }
        >
          导出 CSV
        </a>
        <button className={button} onClick={() => window.print()}>
          打印 / 保存 PDF
        </button>
        {dates.id && <span className="muted">当前广告：{dates.id}</span>}
      </div>
      {stats && (
        <>
          <AdvertisingTrend items={stats.items} />
          <div className="advert-stats-summary">
            {[
              ["曝光", stats.impressions],
              ["点击", stats.clicks],
              [
                "点击率",
                `${stats.impressions ? ((stats.clicks * 100) / stats.impressions).toFixed(2) : 0}%`,
              ],
              ["普通入口 · 进入详情", stats.detail],
              ["普通入口 · 前往官网", stats.outbound],
            ].map(([k, v]) => (
              <div key={k}>
                <span>{k}</span>
                <div>
                  <b>{v}</b>
                </div>
              </div>
            ))}
          </div>
          <div className="advert-table-scroll">
            <table className="advert-table">
              <thead>
                <tr>
                  {[
                    "日期",
                    "页面",
                    "入口",
                    "曝光",
                    "点击",
                    "点击率",
                    "进入详情",
                    "前往官网",
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {stats.items.map((r, i) => (
                  <tr key={i}>
                    <td>{r.date}</td>
                    <td>{r.path}</td>
                    <td>{adLabels[r.position] || "普通收录"}</td>
                    <td>{r.impressions}</td>
                    <td>{r.clicks}</td>
                    <td>{r.ctr}%</td>
                    <td>{r.detail}</td>
                    <td>{r.outbound}</td>
                  </tr>
                ))}
                {!stats.items.length && (
                  <tr>
                    <td colSpan={8}>
                      所选日期暂无数据。曝光须至少 50% 可见并持续 1 秒。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

function AdvertisingTrend({ items }: { items: Statistics["items"] }) {
  const days = new Map<string, { impressions: number; clicks: number }>();
  for (const row of items) {
    const key = String(row.date);
    const d = days.get(key) || { impressions: 0, clicks: 0 };
    d.impressions += Number(row.impressions);
    d.clicks += Number(row.clicks);
    days.set(key, d);
  }
  const values = [...days].sort(([a], [b]) => a.localeCompare(b)),
    max = Math.max(1, ...values.map(([, d]) => d.impressions));
  if (!values.length) return null;
  return (
    <figure style={{ margin: 0 }}>
      <figcaption className="muted">每日曝光趋势 · 悬停查看当天数据</figcaption>
      <div className="advert-stats-chart">
        {values.map(([date, d]) => (
          <div
            key={date}
            title={`${date}：曝光 ${d.impressions} / 点击 ${d.clicks}`}
          >
            <i
              style={{
                height: `${Math.max(2, (d.impressions / max) * 115)}px`,
              }}
            />
            <small>{date.slice(5)}</small>
          </div>
        ))}
      </div>
    </figure>
  );
}
