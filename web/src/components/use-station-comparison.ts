"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";

// A response belongs to both a station set and an exact model. Hide it as soon
// as either changes, even before the next effect has run.
export function useStationComparison(
  enabled: boolean,
  ids: string[],
  model: string,
  revision: number,
) {
  const key =
    enabled && ids.length ? JSON.stringify([ids, model, revision]) : "";
  const [result, setResult] = useState<{
    key: string;
    data?: Record<string, any>;
    error?: string;
  }>({ key: "" });
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const [stations, exactModel] = JSON.parse(key);
    const params = new URLSearchParams({
      stations: stations.join(","),
      model: exactModel,
    });
    api<Record<string, any>>("/public/station-comparison/?" + params, {
      signal: controller.signal,
      cache: "no-store",
    }).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      },
      (error) => {
        if (!controller.signal.aborted)
          setResult({ key, error: error.message });
      },
    );
    return () => controller.abort();
  }, [key]);
  return result.key === key ? result : { key, loading: Boolean(key) };
}
