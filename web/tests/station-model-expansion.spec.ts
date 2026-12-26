import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/public/advertising/", (route) =>
    route.fulfill({
      json: { rankTop: [], sponsor: [], listTop: [], footer: [] },
    }),
  );
  await page.route("**/api/v1/public/advertising/events/", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
});

for (const prefix of ["", "/en"])
  for (const width of [1440, 390]) {
    test(`model catalog loads on expansion, pages and caches ${prefix || "zh"} ${width}`, async ({
      page,
      request,
    }) => {
      await page.setViewportSize({ width, height: 950 });
      const calls: string[] = [];
      page.on("request", (r) => {
        if (/\/public\/stations\/[^/]+\/models\//.test(r.url()))
          calls.push(r.url());
      });
      const ready = page.waitForResponse(
        (r) => r.url().includes("/public/advertising/") && r.ok(),
      );
      const response = await page.goto(prefix + "/stations/?page=2", {
        waitUntil: "domcontentloaded",
      });
      await ready;
      expect(response?.status()).toBe(200);
      expect(calls).toHaveLength(0);
      const expected = await (
        await request.get(
          "/api/v1/public/stations/sicoding/models/?page_size=100",
        )
      ).json();
      expect(expected.modelCount).toBeGreaterThan(32);
      const toggle = page.locator('[data-station-models="sicoding"]');
      await expect(toggle).toContainText(String(expected.modelCount));
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      const panel = page.locator(".station-model-browser");
      const chips = panel.locator(".station-model-chips > a");
      await expect(chips).toHaveCount(32);
      expect(calls).toHaveLength(1);
      await expect(chips.first()).toHaveAttribute(
        "href",
        new RegExp("^" + prefix + "/pricing/\\?model="),
      );
      await panel
        .getByRole("button", {
          name: prefix ? "Show more models" : "查看更多型号",
        })
        .click();
      await expect(chips).toHaveCount(Math.min(64, expected.modelCount));
      expect(calls).toHaveLength(2);
      expect(
        await chips.evaluateAll((nodes) =>
          nodes.map((node) => node.textContent?.trim()),
        ),
      ).toEqual(expected.items.slice(0, 64).map((m: { id: string }) => m.id));
      await panel
        .getByRole("button", {
          name: prefix ? "Collapse models" : "收起模型列表",
        })
        .click();
      await expect(panel).toHaveCount(0);
      await toggle.click();
      await expect(chips).toHaveCount(32);
      expect(calls).toHaveLength(2);
      await panel
        .getByRole("textbox", {
          name: prefix ? "Search model IDs" : "搜索具体型号",
        })
        .fill("claude");
      await panel
        .getByRole("button", { name: prefix ? "Search" : "查询", exact: true })
        .click();
      await expect
        .poll(async () => await chips.count())
        .toBe(
          Math.min(
            32,
            expected.items.filter((m: { id: string }) =>
              m.id.toLowerCase().includes("claude"),
            ).length,
          ),
        );
      expect(calls).toHaveLength(3);
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        )
        .toBe(true);
      await expect(page).toHaveURL(/\/stations\/\?page=2/);
    });
  }

test("catalog failures can be retried; unknown counts remain unknown", async ({
  page,
}) => {
  let attempt = 0;
  await page.route("**/api/v1/public/stations/sicoding/models/**", (route) =>
    ++attempt === 1
      ? route.fulfill({ status: 503, json: { detail: "fixture" } })
      : route.continue(),
  );
  const ready = page.waitForResponse(
    (r) => r.url().includes("/public/advertising/") && r.ok(),
  );
  await page.goto("/stations/?page=2", { waitUntil: "domcontentloaded" });
  await ready;
  await page.locator('[data-station-models="sicoding"]').click();
  const panel = page.locator(".station-model-browser");
  await expect(panel.getByRole("alert")).toBeVisible();
  await panel.getByRole("button", { name: "重试" }).click();
  await expect(panel.locator(".station-model-chips > a")).toHaveCount(32);
  await panel.getByRole("button", { name: "收起模型列表" }).click();
  const pending = page.locator('[data-station-models="auralink"]');
  await expect(pending).toContainText("型号待同步");
  await pending.click();
  await expect(panel).toContainText("尚未同步具体型号");
});

test("mobile cards use the same lazy catalog", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 950 });
  const ready = page.waitForResponse(
    (r) => r.url().includes("/public/advertising/") && r.ok(),
  );
  await page.goto("/stations/?page=2&view=grid", {
    waitUntil: "domcontentloaded",
  });
  await ready;
  await page.locator('[data-station-models="sicoding"]').click();
  await expect(page.locator(".station-model-chips > a")).toHaveCount(32);
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    )
    .toBe(true);
});
