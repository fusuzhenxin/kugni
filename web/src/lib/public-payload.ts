import english from "../../../shared/locales/en.json" with { type: "json" };
import type { PublicPayload } from "@/components/public-controller";
import type { Entity } from "./types";
import {
  exactModelCount,
  minimumModelRate,
} from "../presentation/station-models.mjs";

type QuoteRow = { cells: string[]; brand?: string; ecosystem?: string };
type QuoteSource = Entity & {
  headers?: string[];
  rows?: QuoteRow[];
  station?: string;
};

/** Send the data used by this page and its interactions across the client boundary. */
export function compactPublicPayload(
  payload: PublicPayload,
  interfaceSources?: string[],
): PublicPayload {
  const fullQuotes =
    payload.path === "/pricing" || /^\/models\/[^/]+$/.test(payload.path);
  const sources = payload.pricing.source as QuoteSource[];
  const stations = payload.stations.map((station) => {
    const source = sources.find((row) => row.station === station.slug);
    const { sourceModelIds: _ids, ...summary } = station;
    return { ...summary, modelCount: exactModelCount(station, source) };
  });
  const projected: PublicPayload = {
    ...payload,
    stations,
    pricing: {
      ...payload.pricing,
      source: fullQuotes
        ? sources
        : sources.map(
            (source) =>
              ({
                id: source.id,
                name: source.name,
                status: source.status,
                station: source.station,
                modelCount: exactModelCount(
                  { modelCount: source.modelCount },
                  source,
                ),
                minimumRate: minimumModelRate(source),
                dataAsOf: source.dataAsOf,
                headers: [],
                rows: [],
              }) as QuoteSource,
          ),
    },
    importedModels:
      payload.path === "/models" && payload.importedModels
        ? {
            ...payload.importedModels,
            items: payload.importedModels.items.map((row) => ({
              id: row.id,
              name: row.name,
              slug: row.slug,
              status: row.status,
              modelId: row.modelId,
              summary: row.summary,
              model: row.model,
            })),
          }
        : payload.importedModels,
  };
  // Older APIs without interface provenance retain their complete dictionary.
  if (!interfaceSources) return projected;
  const strings = new Set(interfaceSources);
  function collect(value: unknown) {
    if (typeof value === "string") strings.add(value.trim());
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === "object")
      Object.values(value).forEach(collect);
  }
  const { translations, pendingTranslations, ...content } = projected;
  collect(content);
  const builtins = english as Record<string, string>;
  return {
    ...projected,
    translations: Object.fromEntries(
      Object.entries(translations || {}).filter(
        ([source, translation]) =>
          builtins[source] !== translation &&
          (strings.has(source) || source in builtins),
      ),
    ),
    pendingTranslations: (pendingTranslations || []).filter(
      (source) => strings.has(source) || source in builtins,
    ),
  };
}
