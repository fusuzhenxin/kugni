// Run against a saved bundle of public API responses; never include credentials.
// node --experimental-strip-types scripts/test-public-payload.mjs <fixture.json>
import fs from "node:fs";
import assert from "node:assert/strict";
import { compactPublicPayload } from "../web/src/lib/public-payload.ts";
import { createPresentation } from "../web/src/presentation/render.mjs";
const f = JSON.parse(
  fs.readFileSync(
    process.argv[2] ||
      new URL("../.runtime/seo-public-fixture.json", import.meta.url),
  ),
);
const interfaceSources = JSON.parse(
  fs.readFileSync(new URL("../shared/locales/sources.json", import.meta.url)),
);
const base = {
  catalog: f.catalog,
  stations: f.stations.items,
  pricing: f.pricing,
  reports: f.reports.items,
  plans: f.plans.items,
  translations: f.localization.dictionary,
  pendingTranslations: f.localization.pendingSources,
  content: f.content,
};
let count = 0;
const sizes = [];
for (const path of [
  "/",
  "/stations",
  "/stations/categories/public-service",
  "/stations/aruhub",
  "/models",
  "/models/openai",
  "/models/glm-5-4",
  "/pricing",
  "/coding-plans",
  "/coding-plans/aliyun-bailian/coding-plan",
  "/tools/api-check",
  "/tools/model-fingerprint",
  "/tools/candy-test",
  "/developers",
]) {
  for (const locale of ["zh-CN", "en"]) {
    for (const [query, view] of [
      ["", {}],
      ["page=2", {}],
      ["q=gpt&provider=openai&type=text", {}],
      ["model=GPT", { view: "grid" }],
    ]) {
      const original = {
        ...base,
        path,
        locale,
        query,
        importedModels: path.startsWith("/models")
          ? f.importedModels
          : undefined,
        importedPackages: path.startsWith("/coding-plans")
          ? f.importedPackages
          : undefined,
      };
      if (path === "/models/glm-5-4") original.importedModels = f.modelDetail;
      if (path === "/coding-plans/aliyun-bailian/coding-plan")
        original.importedPackages = f.packageDetail;
      if (path === "/stations/aruhub")
        original.stations = original.stations.map((s) =>
          s.id === f.station.id ? f.station : s,
        );
      const compact = compactPublicPayload(original, interfaceSources);
      const a = createPresentation(original, view),
        b = createPresentation(compact, view);
      for (const key of [
        "header",
        "main",
        "footer",
        "missingTranslations",
        "modelChoices",
      ]) {
        try {
          assert.deepEqual(b[key], a[key]);
        } catch (e) {
          fs.writeFileSync(
            new URL("../.runtime/seo-payload-mismatch.json", import.meta.url),
            JSON.stringify(
              { path, locale, query, key, before: a[key], after: b[key] },
              null,
              2,
            ),
          );
          throw Error(`${path} ${locale} ${query} differs in ${key}`);
        }
      }
      if (!query && locale === "zh-CN")
        sizes.push({
          path,
          before: Buffer.byteLength(JSON.stringify(original)),
          after: Buffer.byteLength(JSON.stringify(compact)),
        });
      count++;
    }
  }
}
console.log(JSON.stringify({ cases: count, sizes }, null, 2));
