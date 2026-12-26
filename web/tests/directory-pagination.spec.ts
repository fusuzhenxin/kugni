import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/public/advertising/", (route) =>
    route.fulfill({
      json: {
        rankTop: [],
        sponsor: [],
        listTop: [],
        footer: [],
      },
    }),
  );
  await page.route("**/api/v1/public/advertising/events/", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
});

for (const prefix of ["", "/en"])
  for (const route of ["/", "/stations/"])
    test(`station pages contain 20 entries without duplicates ${prefix + route}`, async ({
      page,
      request,
    }) => {
      const { items } = await (
        await request.get("/api/v1/public/stations/?page_size=100")
      ).json();
      await page.goto(prefix + route);
      const names = page.locator(".service-ledger [data-station-detail]");
      await expect(names).toHaveCount(Math.min(20, items.length));
      const first = await names.evaluateAll((nodes) =>
        nodes.map((n) => n.getAttribute("href")),
      );
      if (items.length <= 20) return;
      if (route === "/") {
        await expect(page.locator(".home-directory-more a")).toContainText(
          prefix ? "Full directory" : "完整列表",
        );
        await expect(
          page.locator('.station-pagination a[rel="next"]'),
        ).toHaveCount(0);
        await page.locator(".home-directory-more a").click();
        await expect(page).toHaveURL(new RegExp(prefix + "/stations/"));
      }
      if (prefix)
        await expect(page.locator(".station-pagination")).toContainText(
          "Total",
        );
      await page.locator('.station-pagination a[rel="next"]').click();
      await expect(page).toHaveURL(/page=2/);
      await expect(names).toHaveCount(Math.min(20, items.length - 20));
      const second = await names.evaluateAll((nodes) =>
        nodes.map((n) => n.getAttribute("href")),
      );
      expect(new Set([...first, ...second]).size).toBe(
        first.length + second.length,
      );
      expect([...first, ...second]).toEqual(
        items
          .slice(0, 40)
          .map((s: { slug: string }) => prefix + "/stations/" + s.slug + "/"),
      );
      await page.locator('.station-pagination a[rel="prev"]').click();
      await expect(names).toHaveCount(20);
      await expect(names.first()).toHaveAttribute("href", first[0]!);
    });

test("homepage ignores legacy page two and keeps category filtering on the homepage", async ({
  page,
}) => {
  await page.goto("/?page=2");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://www.kugni.com/",
  );
  await expect(page).not.toHaveTitle(/第 2 页/);
  await expect(page.locator(".provider-order").first()).toHaveText("01");
  const originalUrl = page.url();
  await page
    .locator('.catalog-categories [data-action="home-category"]')
    .nth(3)
    .click();
  await page
    .locator('.catalog-categories [data-action="home-category"]')
    .first()
    .click();
  await expect(page.locator(".service-ledger tbody tr")).toHaveCount(20);
  await expect(page.locator(".provider-order").first()).toHaveText("01");
  await expect(page.locator(".home-directory-more")).toContainText("完整列表");
  expect(page.url()).toBe(originalUrl);
});

test("grid pagination preserves model and sorting filters", async ({
  page,
  request,
}) => {
  const { items } = await (
    await request.get("/api/v1/public/stations/?page_size=100&model=GPT")
  ).json();
  test.skip(items.length <= 20, "Requires more than one page of GPT providers");
  await page.goto("/stations/?model=GPT&sort=models&view=grid");
  await expect(page.locator(".site-card")).toHaveCount(20);
  await page.locator('.station-pagination a[rel="next"]').click();
  await expect(page.locator(".site-card")).toHaveCount(
    Math.min(20, items.length - 20),
  );
  const url = new URL(page.url());
  expect(url.searchParams.get("model")).toBe("GPT");
  expect(url.searchParams.get("sort")).toBe("models");
  expect(url.searchParams.get("view")).toBe("grid");
  await expect(
    page.locator('[data-action="view"][data-value="grid"]'),
  ).toHaveClass(/active/);
});

test("rank promotion occupies one of the 20 rows and does not repeat on page two", async ({
  page,
  request,
}) => {
  const { items } = await (
    await request.get("/api/v1/public/stations/?page_size=100")
  ).json();
  test.skip(items.length <= 20, "Requires a second station page");
  const promoted = items.at(-1);
  await page.route("**/api/v1/public/advertising/", (route) =>
    route.fulfill({
      json: {
        rankTop: [
          {
            id: "readonly-rank-pagination",
            name: "Read-only rank fixture",
            stationId: promoted.id,
            placement: "rank_top",
            target: promoted.domain,
            start: "2026-12-01",
            end: "2027-12-01",
          },
        ],
        sponsor: [],
        listTop: [],
        footer: [],
      },
    }),
  );
  await page.goto("/stations/");
  await expect(page.locator(".partner-rank-row")).toHaveCount(1);
  await expect(page.locator(".service-ledger tbody tr")).toHaveCount(20);
  const first = await page
    .locator(".service-ledger [data-station-detail]")
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("href")));
  await page.locator('.station-pagination a[rel="next"]').click();
  await expect(
    page.locator(".service-ledger [data-station-detail]").first(),
  ).toHaveAttribute("href", "/stations/" + items[19].slug + "/");
  await expect(page.locator(".partner-rank-row")).toHaveCount(0);
  const second = await page
    .locator(".service-ledger [data-station-detail]")
    .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("href")));
  expect(new Set([...first, ...second]).size).toBe(items.length);
});
