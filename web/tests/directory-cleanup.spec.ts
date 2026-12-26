import { expect, test } from "@playwright/test";

const campaign = {
  id: "directory-cleanup-readonly",
  name: "展示规则检查",
  target: "https://example.invalid/",
  placement: "list_footer",
  start: "2026-12-01",
  end: "2027-12-01",
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/public/advertising/", (route) =>
    route.fulfill({
      json: {
        rankTop: [],
        sponsor: [],
        listTop: [campaign],
        footer: [campaign],
      },
    }),
  );
  await page.route("**/api/v1/public/advertising/events/", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
});

for (const locale of ["", "/en"])
  test(`list-top placements stay on station directories ${locale || "zh"}`, async ({
    page,
  }) => {
    await page.goto(locale + "/");
    await expect(page.locator(".partner-footer .partner-card")).toHaveCount(1);
    await expect(page.locator('[data-partner-slot="list_top"]')).toHaveCount(0);

    await page.goto(locale + "/models/");
    await expect(page.locator(".partner-footer .partner-card")).toHaveCount(1);
    await expect(page.locator('[data-partner-slot="list_top"]')).toHaveCount(0);
    const detail = await page
      .locator(".catalog-model-name")
      .first()
      .getAttribute("href");
    await page.goto(detail!);
    await expect(page.locator(".partner-footer .partner-card")).toHaveCount(1);
    await expect(page.locator('[data-partner-slot="list_top"]')).toHaveCount(0);

    await page.goto(locale + "/stations/");
    await expect(
      page.locator('[data-partner-slot="list_top"] .partner-card'),
    ).toHaveCount(1);
    await page.goto(locale + "/stations/categories/newly-listed/");
    await expect(
      page.locator('[data-partner-slot="list_top"] .partner-card'),
    ).toHaveCount(1);
  });

test("all stations have a numeric display order in list, filters and cards", async ({
  page,
  request,
}) => {
  const stations = await (
    await request.get("/api/v1/public/stations/?page_size=100")
  ).json();
  await page.goto("/");
  await expect(page.locator(".service-ledger .provider-order")).toHaveCount(
    Math.min(20, stations.total),
  );
  const orders = await page.locator(".provider-order").allTextContents();
  expect(orders.every((value) => /^\d+$/.test(value.trim()))).toBe(true);
  expect(new Set(orders).size).toBe(orders.length);
  await page.locator(".catalog-categories .category-chip").nth(3).click();
  await expect(page.locator('.category-chip[aria-pressed="true"]')).toHaveCount(
    1,
  );
  expect(
    (await page.locator(".provider-order").allTextContents()).every((value) =>
      /^\d+$/.test(value.trim()),
    ),
  ).toBe(true);
  await page.locator('[data-action="view"][data-value="grid"]').click();
  await expect(page.locator(".site-card").first()).toBeVisible();
  expect(
    (await page.locator(".card-rank").allTextContents()).every((value) =>
      /^\d+$/.test(value.trim()),
    ),
  ).toBe(true);
  await page.screenshot({
    path: "verification/directory-cleanup-cards.png",
    fullPage: false,
  });
});

test("model directory shows 30 per page and filtering starts from page one", async ({
  page,
}) => {
  await page.goto("/models/");
  await expect(page.locator(".catalog-table tbody tr")).toHaveCount(30);
  const first = await page.locator(".catalog-model-name").first().textContent();
  await page
    .locator(".catalog-pagination")
    .first()
    .getByRole("link")
    .last()
    .click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator(".catalog-table tbody tr")).toHaveCount(30);
  await expect(page.locator(".catalog-model-name").first()).not.toHaveText(
    first!,
  );
  const providers = page.locator('.catalog-filters select[name="provider"]');
  const provider = await providers
    .locator("option")
    .nth(1)
    .getAttribute("value");
  await providers.selectOption(provider!);
  await page.locator('.catalog-filters button[type="submit"]').click();
  await expect(page).toHaveURL(
    new RegExp("provider=" + encodeURIComponent(provider!)),
  );
  expect(new URL(page.url()).searchParams.has("page")).toBe(false);
  await expect(page.locator(".catalog-pagination").first()).toContainText(
    /1\s*\//,
  );
  await page.screenshot({
    path: "verification/directory-cleanup-models.png",
    fullPage: false,
  });
});
