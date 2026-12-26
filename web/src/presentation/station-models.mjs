export function exactModelCount(station, source) {
  if (
    typeof station.modelCount === "number" &&
    Number.isSafeInteger(station.modelCount) &&
    station.modelCount >= 0
  )
    return station.modelCount;
  const ids = Array.isArray(source?.modelIds)
    ? source.modelIds
    : (source?.rows || []).map((row) => row.cells?.[0]);
  const unique = new Set(
    ids
      .filter((id) => typeof id === "string" && id.trim())
      .map((id) => id.trim()),
  );
  return unique.size || null;
}

export function minimumModelRate(source) {
  if (
    typeof source.minimumRate === "number" &&
    Number.isFinite(source.minimumRate)
  )
    return source.minimumRate;
  const index = source.headers?.indexOf("倍率") ?? -1;
  const rates =
    index < 0
      ? []
      : (source.rows || []).flatMap((row) => {
          const match = String(row.cells?.[index] || "")
            .trim()
            .match(/^(\d+(?:\.\d+)?)\s*[x×]$/i);
          return match && Number.isFinite(Number(match[1]))
            ? [Number(match[1])]
            : [];
        });
  return rates.length ? Math.min(...rates) : null;
}
