import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/public/advertising/**", (route) =>
    route.fulfill({
      json: { rankTop: [], sponsor: [], listTop: [], footer: [] },
    }),
  );
  await page.route("**/api/v1/public/announcement/**", (route) =>
    route.fulfill({ json: { announcement: null } }),
  );
});

test("comparison picker uses the independent standard catalog, displays names, and preserves source IDs", async ({
  page,
  request,
}) => {
  const pricing = await (await request.get("/api/v1/public/pricing/")).json();
  const catalog = pricing.modelCatalog as { modelId: string; name: string }[];
  const standardIds = new Set(catalog.map((m) => m.modelId));
  expect(standardIds.size).toBeGreaterThan(0);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/pricing/");
  const choices = page.locator("#cost-model-options option");
  const values = await choices.evaluateAll((nodes) =>
    nodes.map((n) => (n as HTMLOptionElement).value),
  );
  expect(new Set(values)).toEqual(standardIds);
  expect(values).not.toContain("gpt-4o-2024-11-20");
  expect(values).not.toContain("gpt-5.1-codex");
  const sourceIds = pricing.source.flatMap(
    (s: { rows: { cells: string[] }[] }) => s.rows.map((r) => r.cells[0]),
  );
  const custom = sourceIds.find((id: string) => !standardIds.has(id));
  expect(custom).toBeTruthy();
  expect(values).not.toContain(custom);
  const input = page.getByRole("combobox", { name: "选择模型", exact: true });
  const selected = catalog.find((m) => m.modelId === "gpt-6-astra")!;
  expect(selected).toBeTruthy();
  await input.fill(selected.name);
  const option = page.locator(
    '.public-model-option[data-model-id="gpt-6-astra"]',
  );
  await expect(option).toBeVisible();
  await expect(option).toContainText(selected.name);
  await option.click();
  await expect(page.locator(".pc-result-heading h2")).toHaveText("gpt-6-astra");
  await expect(page.locator(".pc-provider").first()).toBeVisible();
  await page.locator(".pc-provider summary").first().click();
  await expect(page.locator(".pc-group-content").first()).toContainText(
    "站方型号",
  );
  await expect(page.locator(".pc-group-content code").first()).toHaveText(
    "gpt-6-astra",
  );
  await page.screenshot({
    path: "../verification/standard-pricing-models-desktop.png",
  });
  expect(errors).toEqual([]);
});

test("an unmapped routing ID cannot become a comparison model through a URL", async ({
  page,
}) => {
  await page.goto("/pricing/?model=unmapped-provider-routing-id");
  await expect(page.locator(".pc-provider")).toHaveCount(0);
  await expect(
    page.locator(".pc-comparison-caption[role=status]"),
  ).toContainText("尚未确认对应的标准模型");
  const input = page.getByRole("combobox", { name: "选择模型", exact: true });
  await input.fill("unmapped-provider-routing-id");
  await expect(page.locator(".public-model-caption")).toContainText(
    "未找到标准型号",
  );
  await expect(page.locator(".public-model-caption")).not.toContainText(
    "可直接使用输入的 ID",
  );
});

test("English mobile standard picker remains within the viewport in dark mode", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("kugni.theme", "dark"));
  await page.goto("/en/pricing/?model=gpt-6-astra");
  const input = page.getByRole("combobox", {
    name: "Choose model",
    exact: true,
  });
  await expect(page.locator(".pc-model .public-model-toggle")).toBeVisible();
  await input.click();
  await input.fill("gpt-6-astra");
  const option = page.locator(
    '.public-model-option[data-model-id="gpt-6-astra"]',
  );
  await expect(option).toBeVisible();
  await option.click();
  await expect(page.locator(".pc-provider").first()).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../verification/standard-pricing-models-mobile-en.png",
  });
});
