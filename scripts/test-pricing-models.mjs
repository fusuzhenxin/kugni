import assert from "node:assert/strict";
import { comparisonModelCatalog } from "../web/src/presentation/pricing-models.mjs";
import { pricingComparison } from "../web/src/presentation/templates/pricing-comparison.mjs";
import { providerPriceGroups, pricingUsage } from "../web/src/presentation/pricing-quotes.mjs";

const catalog = [
  { modelId: "gpt-standard", name: "GPT Standard", vendor: "OpenAI" },
  { modelId: "gpt-standard-mini", name: "GPT Standard Mini", vendor: "OpenAI" },
  { modelId: "claude-standard", name: "Claude Standard", vendor: "Anthropic" },
];
const quote = (stationId, model, input = 2) => ({
  id: stationId + ":" + model, stationId, model, input, output: 8, cache: 0,
  unit: "百万 Token", currency: "CNY", bucket: "CNY:token", verified: true, group: "standard",
});
const rows = [
  quote("a", "gpt-standard"), quote("b", "custom-fast-route", 1),
  quote("c", "custom-fast-route", 0.1), quote("a", "gpt-standard-mini"),
  quote("a", "gpt-standard-20260101"), quote("a", "gpt-standard-thinking"),
  quote("a", "prefix/gpt-standard"), quote("a", "gpt_standard"),
];
const aliases = [{ stationId: "b", sourceModelId: "custom-fast-route", modelId: "gpt-standard" }];
const result = comparisonModelCatalog(catalog, aliases, rows);
assert.deepEqual(result.models.map((r) => r.id), catalog.map((r) => r.modelId));
assert.equal(result.models[0].verified.size, 2, "count distinct stations after exact or reviewed mapping");
assert.equal(result.records.length, 3, "do not infer date, thinking, path or underscore equivalence");
assert.equal(result.unmappedCount, 5);
assert.equal(result.records[1].sourceModel, "custom-fast-route", "preserve original routing ID");
assert.equal(result.records[1].modelMatch, "alias");
assert.equal(result.records[2].model, "gpt-standard-mini", "mini stays separate");
const groups = providerPriceGroups(result.records.filter((r) => r.model === "gpt-standard"), pricingUsage({}));
assert.equal(groups[0].rows.length, 2);
assert.equal(groups[0].minimum, 2.6, "no unrelated station's cheaper alias can lower the compared price");
const conflict = comparisonModelCatalog(catalog, [...aliases, { ...aliases[0], modelId: "claude-standard" }], rows);
assert.ok(!conflict.records.some((r) => r.stationId === "b"), "conflicting mappings fail closed");
assert.equal(comparisonModelCatalog([], aliases, rows).records.length, 0, "missing registry cannot fall back to provider IDs");
const escape = (v) => String(v ?? "").replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const context = {
  rows, modelCatalog: catalog, modelAliases: aliases,
  sites: ["a", "b", "c"].map((id) => ({ id, name: id, domain: id + ".example" })),
  view: {}, query: "", locale: "zh-CN", icon: () => "", logo: () => "", esc: escape, page: (s) => s,
};
const ui = pricingComparison(context);
const form = ui.snapshotPrices();
assert.ok(form.includes('data-name="GPT Standard"'));
assert.ok(!form.includes('<option value="custom-fast-route"'));
assert.ok(form.includes('data-model-restricted="true"'));
const html = ui.snapshotResults();
assert.ok(html.includes("custom-fast-route"), "reviewed alias stays inspectable in provider details");
assert.ok(!html.includes('data-provider-id="c"'));
const invalid = pricingComparison({ ...context, query: "model=custom-fast-route" }).snapshotResults();
assert.ok(invalid.includes("尚未确认对应的标准模型"));
assert.ok(!invalid.includes('class="pc-provider'));
console.log("Standard pricing models: catalog-only choices, station-scoped aliases, version boundaries, costs, original IDs and unmapped selections passed.");
