import type { Advertisement } from "./advertising";
import type { Entity } from "./types";
export type Ad = Advertisement &
  Entity & {
    displayStatus: string;
    impressions: number;
    clicks: number;
    ctr: number;
    paused?: boolean;
    ownerId?: string;
  };
export type Slot = {
  code: string;
  name: string;
  capacity: number | null;
  used: number;
  remaining: number | null;
};
export type Workspace = {
  items: Ad[];
  summary: Record<string, number>;
  slots: Slot[];
  expiring: Ad[];
  today: string;
};
export type Values = Record<string, unknown>;
export type Mode = {
  kind: "ad" | "order" | "action" | "plan";
  row?: Entity;
  readonly?: boolean;
  action?: string;
  token?: string;
} | null;
export type Statistics = {
  items: Record<string, string | number>[];
  impressions: number;
  clicks: number;
  detail: number;
  outbound: number;
};
export const day = (offset = 0) =>
  new Date(Date.now() + 8 * 3600000 + offset * 86400000)
    .toISOString()
    .slice(0, 10);
export const label = (v: unknown) => String(v ?? "");
export const button = "button secondary small";

export type StatsQuery = {
  start: string;
  end: string;
  id: string;
  position: string;
  traffic: string;
};
export type CalendarDay = {
  date: string;
  slots: (Slot & { items: { id: string; name: string }[] })[];
};
