import fs from "node:fs";
import assert from "node:assert/strict";
import { createPresentation } from "../web/src/presentation/render.mjs";

const fixture = JSON.parse(fs.readFileSync(new URL("../.runtime/seo-public-fixture.json", import.meta.url), "utf8"));
const bank = JSON.parse(fs.readFileSync(new URL("../shared/candy-questions.json", import.meta.url), "utf8"));
for (const total of [0, 3, 7, 20, 21, 100]) {
  const countChoices = [...new Set([...([5,10,15,20].filter(n => n <= total)), ...(total ? [total] : [])])];
  const metadata = { total, categories: bank.categories, categoryOrder: Array.from({length: total}, (_, i) => i % 4), countChoices, version: "fixture" };
  const payload = {
    path: "/tools/candy-test", query: "", locale: "zh-CN",
    catalog: { ...fixture.catalog, testContent: { candy: metadata } },
    stations: fixture.stations.items, pricing: fixture.pricing, reports: fixture.reports.items,
    plans: fixture.plans.items, content: fixture.content,
  };
  const p = createPresentation(payload);
  assert.equal(p.window.KUGNI_MODEL_TEST.questionTotal, total);
  assert.equal(p.window.KUGNI_MODEL_TEST.distributionCounts(total).reduce((a,b) => a+b,0), total);
  for (const count of countChoices) assert.ok(p.main.includes('name="count" value="'+count+'"'));
  const defaultCount = countChoices.includes(10) ? 10 : (countChoices[0] || 0);
  assert.ok(p.main.includes(defaultCount+' / '+total+' 题'));
  if (!total) assert.ok(p.main.includes('disabled>暂无启用的题目'));
}
console.log("6 dynamic question-count and distribution cases passed.");
