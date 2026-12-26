import { expect, test } from "@playwright/test";

const locations = (xml: string) =>
  [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) =>
    m[1].replaceAll("&amp;", "&"),
  );

test("categorized sitemaps contain published canonical pages and no private URLs", async ({
  request,
}) => {
  test.setTimeout(180000);
  const root = await request.get("/sitemap.xml");
  expect(root.status()).toBe(200);
  expect(root.headers()["content-type"]).toContain("application/xml");
  const xml = await root.text();
  expect(xml).toContain("<sitemapindex");
  expect(xml.length).toBeLessThan(10000);
  const maps = locations(xml);
  expect(maps).toContain("https://www.kugni.com/sitemaps/stations-zh.xml");
  expect(maps).toContain("https://www.kugni.com/sitemaps/models-en.xml");
  const chinese: string[] = [],
    english: string[] = [];
  for (const url of maps) {
    const response = await request.get(new URL(url).pathname);
    expect(response.status(), url).toBe(200);
    const body = await response.text();
    expect(body).toContain("<urlset");
    const urls = locations(body);
    expect(urls.length).toBeLessThanOrEqual(1000);
    for (const entry of urls) {
      expect(entry).toMatch(/^https:\/\/www\.kugni\.com\//);
      expect(entry).not.toMatch(/\/(?:admin|publisher|account|auth|api|go)\//);
      expect(new URL(entry).search).toBe("");
    }
    (url.includes("-zh") ? chinese : english).push(...urls);
  }
  const rows = (await (await request.get("/api/v1/public/sitemap/")).json())
    .items as { path: string; allowIndex: boolean }[];
  expect(new Set(chinese).size).toBe(chinese.length);
  expect(new Set(english).size).toBe(english.length);
  expect(new Set(chinese)).toEqual(
    new Set(
      rows
        .filter((r) => r.allowIndex)
        .map((r) => "https://www.kugni.com" + r.path),
    ),
  );
  expect(english.length).toBeGreaterThan(0);
  expect((await request.get("/sitemaps/no-such-map.xml")).status()).toBe(404);
  expect((await request.get("/sitemaps/models-zh-999.xml")).status()).toBe(404);
  for (const url of english
    .filter((u) => !u.includes("/models/"))
    .slice(0, 3)) {
    const page = await request.get(new URL(url).pathname);
    expect(await page.text()).not.toContain('content="noindex');
  }
});

test("AI documents read the full current public directory and current detection methods", async ({
  request,
}) => {
  test.setTimeout(90000);
  const listing = await (
    await request.get("/api/v1/public/stations/?page_size=100")
  ).json();
  const response = await request.get("/data/v1/stations.json");
  const data = await response.json();
  expect(data.total).toBe(listing.total);
  expect(data.items.length).toBe(data.total);
  expect(data.items.at(-1).updatedAt).toBeTruthy();
  const markdown = await request.get("/stations.md");
  expect(markdown.headers()["content-type"]).toContain("text/markdown");
  const body = await markdown.text();
  for (const item of data.items) expect(body).toContain(item.name);
  const llms = await (await request.get("/llms.txt")).text();
  expect(llms).toContain("/stations.md");
  expect(llms).toContain("/data/v1/stations.json");
  expect(llms).not.toContain("/api/v1/");
  const full = await (await request.get("/llms-full.txt")).text();
  expect(full).not.toContain("当前基础报告是本地模拟");
  expect(full).not.toContain("前 20 家服务商");
  expect(full).toContain("14 项检查");
  const models = await (await request.get("/data/v1/models.json")).json();
  expect(models.catalogTotal).toBe(models.catalog.length);
  expect(models.catalogTotal).toBeGreaterThan(30);
  const methods = await (await request.get("/data/v1/methodology.json")).json();
  expect(
    methods.items.some((m: { name: string }) => m.name.includes("模型指纹")),
  ).toBeTruthy();
  expect((await request.get("/data/v1/accounts.json")).status()).toBe(404);
  const robots = await (await request.get("/robots.txt")).text();
  if (response.headers()["x-robots-tag"]?.includes("noindex")) {
    expect(robots).toContain("Disallow: /");
  } else {
    expect(robots).toContain("Allow: /data/v1/");
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toContain("Disallow: /account/");
  }
});

test("important public content remains readable without JavaScript", async ({
  browser,
}) => {
  test.setTimeout(90000);
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto("/models/");
    await expect(page.locator(".catalog-table tbody tr")).toHaveCount(30);
    await page.goto("/stations/");
    await expect(page.locator(".service-ledger tbody tr")).toHaveCount(20);
    await expect(page.locator("h1")).toBeVisible();
  } finally {
    await context.close();
  }
});
