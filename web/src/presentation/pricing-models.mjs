import { groupModelChoices, modelBrand } from "./model-catalog.mjs";

// A routing alias is meaningful only within its station. Never strip suffixes,
// dates, reasoning modes, deployment prefixes or image/context specifications.
export function comparisonModelCatalog(
  catalog = [],
  aliases = [],
  quotes = [],
) {
  const models = new Map();
  for (const item of catalog) {
    const id = String(item.modelId || "").trim();
    if (!id || models.has(id)) continue;
    models.set(id, {
      id,
      name: item.name || id,
      brand: modelBrand(id, item.vendor)?.key || "",
      stations: new Set(),
      verified: new Set(),
      stationCount: item.stationCount || 0,
      verifiedCount: item.verifiedCount || 0,
    });
  }
  const mappings = new Map();
  for (const alias of aliases) {
    if (!models.has(alias.modelId) || !alias.stationId || !alias.sourceModelId)
      continue;
    const key = JSON.stringify([alias.stationId, alias.sourceModelId]);
    // Conflicting mappings are excluded instead of depending on row order.
    mappings.set(
      key,
      mappings.has(key) && mappings.get(key) !== alias.modelId
        ? null
        : alias.modelId,
    );
  }
  const records = [];
  const unmapped = new Set();
  for (const row of quotes) {
    const key = JSON.stringify([row.stationId, row.model]);
    const canonical = mappings.has(key)
      ? mappings.get(key)
      : models.has(row.model)
        ? row.model
        : null;
    if (!canonical) {
      unmapped.add(key);
      continue;
    }
    const model = models.get(canonical);
    model.stations.add(row.stationId);
    if (row.verified) model.verified.add(row.stationId);
    records.push({
      ...row,
      sourceModel: row.model,
      model: canonical,
      modelMatch: mappings.has(key) ? "alias" : "exact",
    });
  }
  for (const model of models.values()) {
    model.stationCount = Math.max(model.stationCount, model.stations.size);
    model.verifiedCount = Math.max(model.verifiedCount, model.verified.size);
  }
  const choices = groupModelChoices(
    [...models.values()].sort(
      (a, b) =>
        b.verifiedCount - a.verifiedCount ||
        b.stationCount - a.stationCount ||
        a.id.localeCompare(b.id),
    ),
  );
  return { models: choices, records, unmappedCount: unmapped.size };
}
