"use client";
import { WorkspaceDatePicker } from "./workspace-date-picker";
import { adLabels } from "@/lib/advertising";
import type { CalendarDay } from "@/lib/advertising-admin";
export function AdvertisingCalendar({
  month,
  setMonth,
  calendar,
}: {
  month: string;
  setMonth: (v: string) => void;
  calendar: CalendarDay[];
}) {
  return (
    <>
      <div className="advert-toolbar">
        <label>
          月度排期{" "}
          <WorkspaceDatePicker
            label="月度排期"
            kind="month"
            value={month}
            onChange={setMonth}
          />
        </label>
        <span className="muted">
          显示已通过及已安排投放的档期；暂停广告不占名额。
        </span>
      </div>
      <div className="advert-table-scroll">
        <div className="advert-calendar">
          {["周一", "周二", "周三", "周四", "周五", "周六", "周日"].map((w) => (
            <b key={w} style={{ padding: 10, fontSize: 13 }}>
              {w}
            </b>
          ))}
          {calendar.map((d, index) => (
            <div
              className="advert-day"
              key={d.date}
              style={
                index === 0
                  ? {
                      gridColumnStart:
                        ((new Date(d.date + "T00:00:00Z").getUTCDay() + 6) %
                          7) +
                        1,
                    }
                  : undefined
              }
            >
              <b>{d.date}</b>
              {d.slots.map((s) => (
                <div key={s.code}>
                  <span>
                    {adLabels[s.code]}：{s.used} / {s.capacity ?? "不限"} · 余{" "}
                    {s.remaining ?? "不限"}
                  </span>
                  {s.items.map((item, index) => (
                    <em key={item.id + index} title={item.name}>
                      {item.name}
                    </em>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
