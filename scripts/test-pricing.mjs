import assert from "node:assert/strict";
import fs from "node:fs";
import {
  buildPricingRows,
  selectPricingRows,
  hasSourcePrice,
  pricingUsage,
  budgetCapacity,
  estimatePricing,
  providerPriceGroups,
} from "../web/src/presentation/pricing-quotes.mjs";
import { createPresentation } from "../web/src/presentation/render.mjs";

const stations = [
  { id: "a", slug: "a", name: "Provider A" },
  { id: "b", slug: "b", name: "Provider B" },
];
const row = (model, group, price, pricing = {}) => ({
  cells: [model, group, "0.5x", price, "0× 输入"],
  pricing,
});
const verified = {
  currency: "CNY",
  unit: "百万 Token",
  input: 2,
  output: 8,
  cache: 0,
  unitVerified: true,
  billingMode: "ratio",
};
const data = {
  items: [],
  source: [
    {
      station: "a",
      dataAsOf: "2026-12-04",
      rows: [
        row("gpt-check", "standard", "¥2 / ¥8", verified),
        row("gpt-check", "thousand", "¥0.001 / ¥0.004", {
          ...verified,
          unit: "千 Token",
          input: 0.001,
          output: 0.004,
        }),
        row("gpt-check", "unknown", "$1 / $5"),
        row("gpt-check", "dynamic", "阶梯/动态计费", {
          ...verified,
          dynamic: true,
        }),
        row("gpt-check", "ratio", "输入 5× / 输出 5×", { unitVerified: false }),
        row("gpt-check", "missing", "—"),
        row("gpt-check-mini", "standard", "¥0 / ¥0", {
          ...verified,
          input: 0,
          output: 0,
        }),
      ],
    },
    {
      station: "b",
      rows: [
        row("gpt-check", "dollar", "$0.5 / $2", {
          ...verified,
          currency: "USD",
          input: 0.5,
          output: 2,
        }),
        row("gpt-check", "per-call", "$0.1 / 次", {
          ...verified,
          currency: "USD",
          unit: "次",
          pricePerCall: 0.1,
        }),
      ],
    },
  ],
};
const rows = buildPricingRows(stations, data);
const group = (name) => rows.find((r) => r.group === name);
assert.equal(rows.length, 9);
assert.equal(
  group("standard").input,
  2,
  "source amounts already include group multiplier",
);
assert.equal(group("thousand").input, 1);
assert.equal(group("standard").cache, 0, "free cache is a real zero");
assert.equal(
  group("unknown").verified,
  false,
  "a dollar sign does not verify token units",
);
assert.equal(
  group("dynamic").verified,
  false,
  "dynamic billing is not a fixed token quote",
);
assert.equal(hasSourcePrice(group("ratio")), true);
assert.equal(hasSourcePrice(group("dynamic")), true);
assert.equal(hasSourcePrice(group("missing")), false);
assert.equal(group("per-call").bucket, "USD:call");
assert.equal(
  selectPricingRows(rows, { model: "gpt-check" }).length,
  8,
  "variants never mix",
);
assert.deepEqual(
  selectPricingRows(rows, {
    model: "gpt-check",
    bucket: "CNY:token",
    sort: "input",
  }).map((r) => r.group),
  ["thousand", "standard"],
);
assert.equal(
  selectPricingRows(rows, {
    model: "gpt-check",
    bucket: "unverified",
    priced: true,
  }).length,
  3,
);
assert.equal(selectPricingRows(rows, { model: "nonexistent" }).length, 0);
assert.equal(
  selectPricingRows(rows, { model: "gpt-check", query: "dollar" })[0].currency,
  "USD",
);
const maintained = buildPricingRows(stations, {
  ...data,
  items: [
    {
      id: "manual",
      station: "a",
      name: "standard",
      modelId: "gpt-check",
      currency: "CNY",
      unit: "千 Token",
      input: 0.003,
      output: 0.006,
      cache: 0,
      multiplier: 0.5,
    },
  ],
});
assert.equal(
  maintained.length,
  9,
  "manual quote overrides the exact station/model/group",
);
assert.equal(
  maintained.find((r) => r.id === "manual:manual").input,
  1.5,
  "multiplier is applied once",
);
for (const invalid of [null, "", false, -1, "NaN", Infinity]) {
  const result = buildPricingRows(stations, {
    source: [
      {
        station: "a",
        rows: [row("x", "bad", "—", { ...verified, input: invalid })],
      },
    ],
  });
  assert.equal(
    result[0].verified,
    false,
    "invalid amounts cannot become zero or money",
  );
}

const contextRows = buildPricingRows(stations, {
  source: [
    {
      station: "a",
      rows: [
        row("context-model", "standard", "tiered", {
          ...verified,
          billingMode: "tiered_expr",
          tiers: [
            {
              minInputTokens: 0,
              maxInputTokens: 272000,
              input: 2,
              output: 8,
              cache: 0.2,
            },
            {
              minInputTokens: 272001,
              maxInputTokens: null,
              input: 4,
              output: 12,
              cache: 0.4,
            },
          ],
        }),
      ],
    },
  ],
});
assert.equal(contextRows[0].verified, true);
assert.equal(
  estimatePricing(
    contextRows[0],
    pricingUsage({ scenario: "custom", contextTokens: 272000 }),
  ),
  3.6,
);
assert.equal(
  estimatePricing(
    contextRows[0],
    pricingUsage({ scenario: "custom", contextTokens: 272001 }),
  ),
  6.4,
);
assert.equal(
  estimatePricing(
    contextRows[0],
    pricingUsage({ scenario: "custom", contextTokens: 272001, cacheHit: 50 }),
  ),
  4.6,
);
const f = JSON.parse(
  fs.readFileSync(
    new URL("../.runtime/seo-public-fixture.json", import.meta.url),
  ),
);
const base = {
  path: "/pricing",
  locale: "zh-CN",
  query: "",
  catalog: f.catalog,
  stations: f.stations.items,
  pricing: f.pricing,
  reports: f.reports.items,
  plans: f.plans.items,
  content: f.content,
  translations: f.localization.dictionary,
};
base.pricing = {
  items: [],
  source: [{ ...data.source[0], station: base.stations[0].slug }],
  modelCatalog: [{ modelId: "gpt-check", name: "GPT Check", vendor: "OpenAI" }],
  modelAliases: [],
};
const render = (query = "", view = {}) =>
  createPresentation({ ...base, query }, view).main;
assert.match(
  render(),
  /pc-provider/,
  "sources render without manually maintained quotes",
);
assert.doesNotMatch(render(), /暂未发布标准报价|使用预算|全部计费方式/);
assert.match(render("model=gpt-check"), /pc-unverified/);
assert.match(render("model=gpt-check"), /暂无可比单价: 0/, "providers with verified groups are not also counted as missing prices");
assert.doesNotMatch(render("model=not-a-model"), /data-quote-id=/);
assert.match(render("model=gpt-check"), /¥1.80/);
const usage = pricingUsage();
assert.equal(estimatePricing(group("standard"), usage), 3.6);
assert.equal(estimatePricing(group("unknown"), usage), null);
assert.equal(
  estimatePricing(
    group("standard"),
    pricingUsage({
      scenario: "custom",
      inputTokens: 1000000,
      outputTokens: 200000,
      cacheHit: 50,
    }),
  ),
  2.6,
);
assert.equal(pricingUsage({ scenario: "custom", cacheHit: 101 }).valid, false);
assert.equal(
  pricingUsage({ scenario: "custom", inputTokens: "" }).valid,
  false,
);
assert.equal(
  budgetCapacity(group("standard"), usage, 3.6).totalTokens,
  1200000,
);
assert.equal(budgetCapacity(group("unknown"), usage, 100), null);
assert.equal(budgetCapacity(group("standard"), usage, ""), null);
const providers = providerPriceGroups(
  rows.filter((r) => r.model === "gpt-check"),
  usage,
);
assert.deepEqual(
  providers.map((g) => g.bucket),
  ["CNY:token", "USD:call", "USD:token"],
);
const cny = providers.find((g) => g.bucket === "CNY:token");
assert.equal(
  cny.rows.filter((r) => r.stationId === "a").length,
  1,
  "a provider appears once per currency/unit",
);
assert.equal(cny.rows.find((r) => r.model === "gpt-check")?.group, "thousand");
const selected = providerPriceGroups(
  rows.filter((r) => r.model === "gpt-check"),
  usage,
  { "CNY:token:a": group("standard").id },
);
assert.equal(selected.find((g) => g.bucket === "CNY:token").rows[0].total, 3.6);
const en = createPresentation({
  ...base,
  locale: "en",
  query: "model=gpt-check",
}).main;
assert.match(en, /Cost for this workload/);
assert.match(en, /Providers without comparable prices/);
assert.doesNotMatch(en, /暂无报价数据|同一型号，各家怎么收费/);
console.log(
  "Pricing units, provider grouping, cache calculations, selected groups and bilingual SSR passed.",
);
