import { test, expect } from "@playwright/test";

for (const locale of ["", "/en"]) {
  test(`model entry shows 20 providers per page and keeps search ${locale || "zh"}`, async ({ page, request }) => {
    const data = await (await request.get("/api/v1/public/stations/?page_size=100&model=GPT")).json();
    const items = data.items.filter((station: { models: string[] }) => station.models.includes("GPT"));
    expect(items.length).toBeGreaterThan(20);
    await page.goto(locale + "/");
    await page.locator('.hero-model-hub .model-index-item[href$="/models/openai/"]').first().click();
    const rows = page.locator(".service-ledger [data-station-detail]");
    await expect(rows).toHaveCount(20);
    const seen: string[] = [];
    for (let current = 1; current <= Math.ceil(items.length / 20); current++) {
      await expect(rows).toHaveCount(Math.min(20, items.length - (current - 1) * 20));
      const hrefs = await rows.evaluateAll(nodes => nodes.map(node => node.getAttribute("href")!));
      seen.push(...hrefs);
      if (current * 20 < items.length) await page.locator('.station-pagination a[rel="next"]').click();
    }
    expect(new Set(seen).size).toBe(items.length);
    expect(seen.slice().sort()).toEqual(items.map((s: { slug: string }) => locale + "/stations/" + s.slug + "/").sort());
    await page.goto(locale + "/models/openai/?page=2&q=api#model-providers");
    await expect(page.locator('#provider-search input')).toHaveValue("api");
    const next = page.locator('.station-pagination a[rel="next"]');
    if (await next.count()) expect(new URL((await next.getAttribute("href"))!, page.url()).searchParams.get("q")).toBe("api");
    await page.locator('#provider-search input').fill(items[0].name);
    await page.locator('#provider-search button').click();
    await expect(rows).toHaveCount(1);
    await expect(page.locator('.provider-order').first()).toHaveText("01");
  });
}

test("model provider pagination works in server HTML without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.goto('/models/claude/');
    await expect(page.locator('.service-ledger [data-station-detail]')).toHaveCount(20);
    await page.locator('.station-pagination a[rel="next"]').click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.locator('.service-ledger [data-station-detail]')).toHaveCount(20);
    await expect(page.locator('.provider-order').first()).toHaveText('21');
  } finally { await context.close(); }
});
