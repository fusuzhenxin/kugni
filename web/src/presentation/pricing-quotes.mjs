import profiles from "../../../shared/pricing-profiles.json" with { type: "json" };
// Public quotation data only. Ratios and scraped expressions are never evaluated.
const numeric = (value) =>
  (typeof value === "number" || (typeof value === "string" && value.trim())) &&
  Number.isFinite(Number(value)) &&
  Number(value) >= 0
    ? Number(value)
    : null;
const meaningful = (value) =>
  !!String(value || "").trim() &&
  !/^(?:—|-|未公开|暂无公开价格|未提供|未知|未配置报价)$/.test(
    String(value).trim(),
  );

function normalize(value, manual = false) {
  const token = ["百万 Token", "千 Token"].includes(value.unit);
  const rawTiers = Array.isArray(value.tiers) ? value.tiers : [];
  let minimum = 0;
  const validTiers = rawTiers.length >= 1 && rawTiers.length <= 100 && rawTiers.every((tier, index) => {
    if (!tier || !Number.isSafeInteger(tier.minInputTokens) || tier.minInputTokens !== minimum) return false;
    const upper = tier.maxInputTokens;
    if (index === rawTiers.length - 1 ? upper != null : !Number.isSafeInteger(upper) || upper < Math.max(1, minimum) || upper > 1e12) return false;
    minimum = upper == null ? 0 : upper + 1;
    return typeof tier.input === "number" && numeric(tier.input) != null && typeof tier.output === "number" && numeric(tier.output) != null && (tier.cache == null || typeof tier.cache === "number" && numeric(tier.cache) != null);
  });
  const tiered = token && profiles.tierModes.includes(value.billingMode) && validTiers;
  const simple =
    (!(value.tiers && (!Array.isArray(value.tiers) || value.tiers.length)) || tiered) &&
    (tiered || !value.billingMode || profiles.simpleModes.includes(value.billingMode)) &&
    (!(value.dynamic || value.billingExpression) || tiered && value.billingMode === "tiered_expr") &&
    (value.cache == null || numeric(value.cache) != null);
  const allowed =
    (manual || value.unitVerified === true) &&
    simple &&
    ["CNY", "USD"].includes(value.currency);
  const multiplier = manual ? numeric(value.multiplier ?? 1) : 1;
  const factor = (value.unit === "千 Token" ? 1000 : 1) * (multiplier ?? 1);
  const amount = (key) => {
    const n = numeric(value[key]);
    const result = n == null ? null : n * factor;
    return result != null && Number.isFinite(result) ? result : null;
  };
  const input = amount("input"),
    output = amount("output");
  const call = numeric(value.pricePerCall);
  const verified =
    allowed &&
    multiplier != null &&
    (token
      ? input != null && output != null
      : value.unit === "次" && call != null);
  return {
    verified,
    currency: verified ? value.currency : "",
    unit: verified ? (token ? "百万 Token" : "次") : "",
    input: verified && token ? input : null,
    output: verified && token ? output : null,
    cache: verified && token ? amount("cache") : null,
    pricePerCall: verified && !token ? call * (multiplier ?? 1) : null,
    tiers:
      verified && tiered
        ? rawTiers.map((t) => ({
            minInputTokens: t.minInputTokens,
            maxInputTokens: t.maxInputTokens,
            input: Number(t.input) * factor,
            output: Number(t.output) * factor,
            cache: numeric(t.cache) == null ? null : Number(t.cache) * factor,
          }))
        : [],
    billingScope: verified ? String(value.billingScope || "") : "",
    bucket: verified
      ? value.currency + ":" + (token ? "token" : "call")
      : "unverified",
  };
}

export function buildPricingRows(stations = [], pricing = {}) {
  const rows = [];
  for (const station of stations) {
    const source =
      station.sourcePricing ||
      (pricing.source || []).find((s) => s.station === station.slug);
    for (const [index, row] of (source?.rows || []).entries()) {
      const cells = row.cells || [],
        model = String(cells[0] || "").trim();
      if (!model) continue;
      const p = row.pricing || {};
      rows.push({
        id: "source:" + station.id + ":" + index,
        stationId: station.id,
        model,
        brand: row.ecosystem || row.brand || "",
        group: String(cells[1] || "公开"),
        rate: String(cells[2] || "—"),
        price: String(cells[3] || "—"),
        cacheText: String(cells[4] || "—"),
        dynamic:
          !!p.dynamic ||
          !!p.billingExpression ||
          /动态|阶梯/.test(String(cells[3] || "")),
        updatedAt: source.collectedAt || source.dataAsOf || "",
        sourceUrl: source.sourceUrl || source.sourceApiUrl || "",
        ...normalize(p),
      });
    }
  }
  for (const q of pricing.items || []) {
    const station = stations.find((s) =>
      [s.id, s.slug, s.name].includes(q.stationId || q.station),
    );
    if (!station || !q.modelId) continue;
    const group = String(q.group || q.name || "公开");
    const row = {
      id: "manual:" + q.id,
      stationId: station.id,
      model: String(q.modelId).trim(),
      brand: "",
      group,
      rate: q.multiplier == null ? "—" : q.multiplier + "x",
      price: "—",
      cacheText: "—",
      dynamic: false,
      updatedAt: q.updatedAt || q.updated_at || "",
      sourceUrl: q.sourceUrl || "",
      ...normalize(q, true),
    };
    // An explicitly maintained quote replaces the same station/model/group snapshot.
    const index = rows.findIndex(
      (r) =>
        r.stationId === row.stationId &&
        r.model === row.model &&
        r.group === group,
    );
    if (index < 0) rows.push(row);
    else rows[index] = row;
  }
  return rows;
}

export const hasSourcePrice = (row) =>
  row.verified || row.dynamic || meaningful(row.price);
export const hasMoneyText = (row) => /[¥￥$]\s*\d/.test(row.price);
export const quoteAmount = (row, key) =>
  row.unit === "次" ? row.pricePerCall : row[key];

export const PRICE_SCENARIOS = {
  daily: {
    inputTokens: 1000000,
    outputTokens: 200000,
    cacheHit: 0,
    calls: 100,
    contextTokens: 10000,
  },
  coding: {
    inputTokens: 5000000,
    outputTokens: 1000000,
    cacheHit: 0,
    calls: 1000,
    contextTokens: 100000,
  },
  writing: {
    inputTokens: 1000000,
    outputTokens: 2000000,
    cacheHit: 0,
    calls: 100,
    contextTokens: 20000,
  },
};

export function pricingUsage(state = {}) {
  const scenario = PRICE_SCENARIOS[state.scenario] || PRICE_SCENARIOS.daily;
  const result =
    state.scenario === "custom"
      ? Object.fromEntries(
          Object.keys(scenario).map((key) => [
            key,
            numeric(state[key] ?? scenario[key]),
          ]),
        )
      : { ...scenario };
  const valid =
    Object.values(result).every((v) => v != null && v <= 1e12) &&
    result.cacheHit <= 100;
  return { ...result, valid };
}

export function resolveContextPrice(row, usage) {
  if (!row.tiers?.length || !usage.valid) return row;
  const tier = row.tiers.find(
    (t) =>
      usage.contextTokens >= t.minInputTokens &&
      (t.maxInputTokens == null || usage.contextTokens <= t.maxInputTokens),
  );
  return tier
    ? {
        ...row,
        input: tier.input,
        output: tier.output,
        cache: tier.cache,
        contextTier: { min: tier.minInputTokens, max: tier.maxInputTokens },
      }
    : { ...row, verified: false };
}

export function estimatePricing(row, usage) {
  row = resolveContextPrice(row, usage);
  if (!row.verified || !usage.valid) return null;
  const hit = usage.cacheHit / 100;
  if (row.unit !== "次" && hit > 0 && row.cache == null) return null;
  const total =
    row.unit === "次"
      ? row.pricePerCall * usage.calls
      : (usage.inputTokens * (1 - hit) * row.input +
          usage.outputTokens * row.output +
          usage.inputTokens * hit * (row.cache ?? 0)) /
        1e6;
  return Number.isFinite(total) && total >= 0 ? total : null;
}

export function budgetCapacity(row, usage, budget) {
  const amount = numeric(budget),
    cost = estimatePricing(row, usage);
  if (amount == null || cost == null || cost <= 0) return null;
  const scale = amount / cost;
  const result = {
    totalTokens: (usage.inputTokens + usage.outputTokens) * scale,
    calls: usage.calls * scale,
  };
  return Object.values(result).every(Number.isFinite) ? result : null;
}

// Each provider gets one visible row. Groups remain available inside its details.
export function providerPriceGroups(
  rows,
  usage,
  selections = {},
  sort = "total",
) {
  const buckets = new Map();
  for (const row of rows.filter((r) => r.verified)) {
    if (!buckets.has(row.bucket)) buckets.set(row.bucket, new Map());
    const providers = buckets.get(row.bucket);
    if (!providers.has(row.stationId)) providers.set(row.stationId, []);
    providers.get(row.stationId).push({
      ...resolveContextPrice(row, usage),
      total: estimatePricing(row, usage),
    });
  }
  const compare = (a, b) =>
    sort === "input" || sort === "output"
      ? (quoteAmount(a, sort) ?? Infinity) - (quoteAmount(b, sort) ?? Infinity)
      : (a.total ?? Infinity) - (b.total ?? Infinity) ||
        (a.input ?? Infinity) - (b.input ?? Infinity);
  return [...buckets.entries()]
    .map(([bucket, providers]) => {
      const items = [...providers.entries()]
        .map(([id, options]) => {
          options.sort(compare);
          const selected = options.find(
            (q) => q.id === selections[bucket + ":" + id],
          );
          const publicDefault = options.find(
            (q) =>
              !/管理员|运维|内部|临时|(?:^|[^a-z])admin(?:$|[^a-z])/i.test(
                q.group,
              ),
          );
          return {
            ...(selected || publicDefault || options[0]),
            options,
            selected: !!selected,
          };
        })
        .sort(compare);
      const totals = items.map((r) => r.total).filter((n) => n != null);
      return {
        bucket,
        rows: items,
        minimum: totals.length ? Math.min(...totals) : null,
        maximum: totals.length ? Math.max(...totals) : null,
      };
    })
    .sort((a, b) => (a.bucket < b.bucket ? -1 : 1));
}

export function selectPricingRows(
  rows,
  { model, query = "", priced = false, bucket = "", sort = "source" },
) {
  const text = query.toLowerCase().trim();
  return rows
    .filter(
      (r) =>
        r.model === model &&
        (!priced || hasSourcePrice(r)) &&
        (!bucket || r.bucket === bucket) &&
        `${r.stationName || ""} ${r.domain || ""} ${r.group}`
          .toLowerCase()
          .includes(text),
    )
    .sort((a, b) => {
      // Monetary sorting is valid only within one verified currency/unit bucket.
      if (
        ["input", "output"].includes(sort) &&
        bucket &&
        bucket !== "unverified"
      )
        return (
          (quoteAmount(a, sort) ?? Infinity) -
          (quoteAmount(b, sort) ?? Infinity)
        );
      return (
        Number(b.verified) - Number(a.verified) ||
        Number(hasMoneyText(b)) - Number(hasMoneyText(a)) ||
        Number(hasSourcePrice(b)) - Number(hasSourcePrice(a))
      );
    });
}
