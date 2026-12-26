"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { layoutViewport } from "@/lib/layout-viewport";
import { Icon } from "./ui";
import "@/styles/workspace-date-picker.css";

const pad = (v: number) => String(v).padStart(2, "0");
const dateKey = (v: Date) =>
  `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
function today() {
  const d = new Date();
  return new Date(d.getTime() + (d.getTimezoneOffset() + 480) * 60000);
}
export function WorkspaceDatePicker({
  id,
  label,
  value,
  onChange,
  kind = "date",
  disabled = false,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  kind?: "date" | "time" | "month";
  disabled?: boolean;
}) {
  const uid = useId(),
    trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false),
    [month, setMonth] = useState(() => new Date()),
    [months, setMonths] = useState(kind === "month"),
    [time, setTime] = useState(["00", "00"]);
  const close = () => {
    panel.current?.hidePopover();
    setOpen(false);
  };
  const position = () => {
    if (!trigger.current || !panel.current) return;
    const viewport = layoutViewport(trigger.current),
      { rect, width, height } = viewport;
    const w = Math.min(304, width - 24),
      h = Math.min(kind === "time" ? 290 : 360, height - 24);
    const below = height - rect.bottom - 12,
      above = rect.top - 12;
    Object.assign(panel.current.style, {
      width: `${w}px`,
      maxHeight: `${height - 24}px`,
      left: `${Math.max(12, Math.min(rect.left, width - w - 12))}px`,
      top: `${Math.max(12, Math.min(below >= h || below >= above ? rect.bottom + 7 : rect.top - h - 7, height - h - 12))}px`,
    });
  };
  const show = () => {
    if (disabled) return;
    const parts = value.split("-").map(Number),
      d = today();
    setMonth(
      parts[0] >= 1900 && parts[1] >= 1
        ? new Date(parts[0], parts[1] - 1, 1)
        : new Date(d.getFullYear(), d.getMonth(), 1),
    );
    setMonths(kind === "month");
    setTime(
      /^\d{2}:\d{2}$/.test(value)
        ? value.split(":")
        : [pad(d.getHours()), pad(d.getMinutes())],
    );
    position();
    panel.current?.showPopover();
    setOpen(true);
  };
  useLayoutEffect(() => {
    if (open) {
      position();
      if (kind === "time")
        panel.current
          ?.querySelectorAll<HTMLElement>('[role="listbox"]')
          .forEach((column) => {
            const selected = column.querySelector<HTMLElement>(
              '[aria-selected="true"]',
            );
            if (selected)
              column.scrollTop =
                selected.offsetTop -
                column.offsetTop -
                column.clientHeight / 2 +
                16;
          });
      else
        panel.current
          ?.querySelector<HTMLButtonElement>(
            '[aria-selected="true"],[aria-current="date"]',
          )
          ?.focus({ preventScroll: true });
    }
  }, [open, months, kind]);
  useEffect(() => {
    if (!open) return;
    const reposition = (e: Event) => {
      if (!(e.target instanceof Node && panel.current?.contains(e.target)))
        position();
    };
    document.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      document.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [open]);
  const choose = (next: string) => {
    onChange(next);
    close();
    trigger.current?.focus({ preventScroll: true });
  };
  const year = month.getFullYear(),
    m = month.getMonth(),
    first = new Date(year, m, 1),
    start = new Date(year, m, 1 - ((first.getDay() + 6) % 7));
  const dates = Array.from(
    { length: 42 },
    (_, i) =>
      new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
  );
  const move = (direction: number) =>
    setMonth(
      new Date(
        year + (months ? direction : 0),
        m + (months ? 0 : direction),
        1,
      ),
    );
  return (
    <div className="workspace-date-picker">
      <button
        type="button"
        id={id}
        ref={trigger}
        className="workspace-date-trigger"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={uid}
        disabled={disabled}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            show();
          }
        }}
      >
        <span className={value ? "" : "is-empty"}>
          {value
            ? value.replaceAll("-", "/")
            : kind === "time"
              ? "选择时间"
              : kind === "month"
                ? "选择月份"
                : "选择日期"}
        </span>
        <Icon name={kind === "time" ? "clock" : "calendar"} size={17} />
      </button>
      <div
        id={uid}
        ref={panel}
        popover="auto"
        role="dialog"
        aria-label={`${label}选择`}
        className="workspace-date-panel"
        onToggle={(e) => setOpen(e.currentTarget.matches(":popover-open"))}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            close();
            trigger.current?.focus({ preventScroll: true });
          }
        }}
      >
        {kind === "time" ? (
          <>
            <div className="workspace-date-title">
              选择时间 <small>北京时间</small>
            </div>
            <div className="workspace-time-columns">
              {[24, 60].map((count, index) => (
                <div
                  key={index}
                  role="listbox"
                  aria-label={index ? "分钟" : "小时"}
                >
                  {Array.from({ length: count }, (_, n) => (
                    <button
                      key={n}
                      type="button"
                      role="option"
                      aria-selected={time[index] === pad(n)}
                      onClick={() =>
                        setTime((v) =>
                          v.map((p, i) => (i === index ? pad(n) : p)),
                        )
                      }
                    >
                      {pad(n)} {index ? "分" : "时"}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="workspace-date-header">
              <button
                type="button"
                aria-label={months ? "上一年" : "上个月"}
                onClick={() => move(-1)}
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => {
                  if (kind !== "month") setMonths(!months);
                }}
                disabled={kind === "month"}
                aria-label="切换年月选择"
              >
                {year} 年 {months ? "" : `${m + 1} 月`} <span>⌄</span>
              </button>
              <button
                type="button"
                aria-label={months ? "下一年" : "下个月"}
                onClick={() => move(1)}
              >
                ›
              </button>
            </div>
            {months ? (
              <div className="workspace-month-grid">
                {Array.from({ length: 12 }, (_, i) => (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={m === i}
                    onClick={() => {
                      if (kind === "month") choose(`${year}-${pad(i + 1)}`);
                      else {
                        setMonth(new Date(year, i, 1));
                        setMonths(false);
                      }
                    }}
                  >
                    {i + 1} 月
                  </button>
                ))}
              </div>
            ) : (
              <>
                <div className="workspace-weekdays">
                  {["一", "二", "三", "四", "五", "六", "日"].map((w) => (
                    <span key={w}>{w}</span>
                  ))}
                </div>
                <div
                  className="workspace-day-grid"
                  role="grid"
                  aria-label={`${year}年${m + 1}月`}
                  onKeyDown={(e) => {
                    const delta = (
                      {
                        ArrowLeft: -1,
                        ArrowRight: 1,
                        ArrowUp: -7,
                        ArrowDown: 7,
                      } as Record<string, number>
                    )[e.key];
                    if (delta && (e.target as HTMLElement).dataset.day) {
                      e.preventDefault();
                      const index = dates.findIndex(
                        (d) =>
                          dateKey(d) === (e.target as HTMLElement).dataset.day,
                      );
                      const next =
                        dates[Math.max(0, Math.min(41, index + delta))];
                      panel.current
                        ?.querySelector<HTMLButtonElement>(
                          `[data-day="${dateKey(next)}"]`,
                        )
                        ?.focus();
                    }
                  }}
                >
                  {dates.map((d) => {
                    const key = dateKey(d);
                    return (
                      <button
                        type="button"
                        key={key}
                        data-day={key}
                        role="gridcell"
                        aria-label={key}
                        aria-selected={value === key}
                        aria-current={
                          key === dateKey(today()) ? "date" : undefined
                        }
                        className={d.getMonth() !== m ? "outside-month" : ""}
                        onClick={() => choose(key)}
                      >
                        {d.getDate()}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}
        <div className="workspace-date-footer">
          <button type="button" onClick={() => choose("")}>
            清空
          </button>
          <button
            type="button"
            onClick={() => {
              const d = today();
              choose(
                kind === "time"
                  ? `${pad(d.getHours())}:${pad(d.getMinutes())}`
                  : kind === "month"
                    ? dateKey(d).slice(0, 7)
                    : dateKey(d),
              );
            }}
          >
            {kind === "time" ? "现在" : kind === "month" ? "本月" : "今天"}
          </button>
          {kind === "time" && (
            <button
              type="button"
              className="confirm"
              onClick={() => choose(time.join(":"))}
            >
              确定
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
