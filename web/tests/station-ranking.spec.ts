import { test, expect } from "@playwright/test";

test("automatic station ranks match the API across model filters, pagination and mobile cards", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/v1/public/advertising/", (route) =>
    route.fulfill({
      json: { rankTop: [], sponsor: [], footer: [], listTop: [] },
    }),
  );
  const expected = async (model = "", sort = "recommended") =>
    (
      await (
        await request.get(
          "/api/v1/public/stations/?page_size=100&sort=" +
            sort +
            "&model=" +
            encodeURIComponent(model),
        )
      ).json()
    ).items;
  const ids = () =>
    page
      .locator(".service-ledger .table-name")
      .evaluateAll((links) =>
        links.map((link) => (link as HTMLElement).dataset.stationId),
      );
  const all = await expected();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/stations/");
  await expect
    .poll(ids)
    .toEqual(all.slice(0, 20).map((r: { id: string }) => r.id));
  await expect(page.locator(".station-ranking")).toHaveCount(0);
  await expect(
    page.locator(".service-ledger .snapshot-status-bar"),
  ).toHaveCount(Math.min(20, all.length));
  for (const item of all.slice(0, 20)) {
    const row = page.locator("tr").filter({
      has: page.locator(`.table-name[data-station-id="${item.id}"]`),
    });
    const meter = row.getByRole("meter");
    await expect(meter).toBeVisible();
    if (item.ranking.availability != null) {
      await expect(meter).toHaveAttribute(
        "aria-valuenow",
        String(item.ranking.availability),
      );
      await expect(meter).toHaveAttribute("aria-label", /近30天实测/);
      await expect(row.locator(".stability-source")).toContainText("本站实测");
    } else {
      await expect(meter).toHaveAttribute("aria-label", /来源可用率快照/);
    }
  }
  await expect(page.locator(".catalog-data-note")).toContainText("分数50%");
  await expect(page.locator(".result-controls")).toContainText("综合排名");
  if (all.length > 20) {
    await page.locator('.station-pagination a[rel="next"]').click();
    await expect
      .poll(ids)
      .toEqual(all.slice(20, 40).map((r: { id: string }) => r.id));
    await expect(page.locator(".provider-order").first()).toHaveText("21");
  }
  await page.goto("/stations/?model=GPT");
  const gpt = await expected("GPT");
  await expect
    .poll(ids)
    .toEqual(gpt.slice(0, 20).map((r: { id: string }) => r.id));
  await expect(page.locator(".result-controls")).toContainText("模型实测排名");
  await expect(page.locator(".station-ranking")).toHaveCount(0);
  await expect(
    page.locator(".service-ledger .snapshot-status-bar"),
  ).toHaveCount(Math.min(20, gpt.length));
  await page.screenshot({
    path: "../verification/station-ranking-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-action="view"][data-value="grid"]').click();
  await expect(page.locator(".site-card")).not.toHaveCount(0);
  await expect(page.locator(".site-card .station-ranking")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../verification/station-ranking-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "切换明暗主题" }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../verification/station-ranking-mobile-dark.png",
    fullPage: true,
  });
  await page.goto("/en/stations/?model=GPT");
  await expect(page.locator(".result-controls")).toContainText(
    "Model test ranking",
  );
  expect(errors).toEqual([]);
});
