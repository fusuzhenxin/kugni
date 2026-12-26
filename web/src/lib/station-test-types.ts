export type StationTestKind = "fingerprint" | "pelican";
export type StationTestState =
  | "match"
  | "different"
  | "uncertain"
  | "uncalibrated"
  | "insufficient"
  | "failed"
  | "generated";
export interface StationTestItem {
  id: string;
  model: string;
  group: string;
  date: string;
  type: string;
  href: string;
  state: StationTestState;
  elapsedMs: number | null;
  complete: boolean | null;
  animationDetected?: boolean;
  codePresent?: boolean;
  artworkUrl?: string | null;
  fingerprint?: {
    prediction?: string;
    predictionName?: string;
    probability?: number | null;
    family?: string;
    usedOutputs?: number;
    bank?: { models?: number; builtAt?: string; source?: string };
    candidates: {
      model: string;
      name?: string;
      probability: number | null;
      family?: string;
    }[];
  };
}
export interface StationTestSummary {
  family: string;
  model: string;
  group: string;
  updatedAt: string | null;
  fingerprint: { history: StationTestItem[]; total: number; matched: number };
  pelican: { count: number; updatedAt: string | null };
}
export interface StationTestHistory {
  station: { id: string; name: string; slug: string };
  kind: StationTestKind;
  family: string;
  model: string;
  group: string;
  models: { model: string; group: string }[];
  items: StationTestItem[];
  total: number;
  page: number;
  pageSize: number;
}
