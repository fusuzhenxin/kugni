import { test, expect, type Page } from "@playwright/test";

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

async function chooseModel(page: Page, id: string) {
  const field = page.getByRole("combobox", { name: "选择模型", exact: true });
  await field.fill(id);
  await page.locator(`.public-model-option[data-model-id="${id}"]`).click();
  await expect(page.locator(".pc-result-heading h2")).toHaveText(id);
}

test("default comparison directly shows costs, hides raw ratios, and hydrates consistently", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (/hydration|hydrated/i.test(message.text())) errors.push(message.text());
  });
  await page.goto("/pricing/");
  await expect(page.locator(".pc-provider").first()).toBeVisible();
  await expect(page.getByRole("group", { name: "参考用量" })).toBeVisible();
  await expect(page.locator('[name="bucket"]')).toHaveCount(0);
  await expect(page.locator('[data-action="demo-mode"]')).toHaveCount(0);
  await expect(page.locator(".pc-unverified")).not.toHaveAttribute("open", "");
  const counts = await page.locator(".pc-currency").evaluateAll((sections) =>
    sections.map((section) => {
      const ids = [...section.querySelectorAll(".pc-provider")].map((node) =>
        node.getAttribute("data-provider-id"),
      );
      return ids.length === new Set(ids).size;
    }),
  );
  expect(counts.every(Boolean)).toBe(true);
  await page.screenshot({ path: "../verification/pricing-guided-desktop.png" });
  expect(errors).toEqual([]);
});

test("one visible row per provider and currency; group selection recalculates costs", async ({
  page,
}) => {
  await page.goto("/pricing/?model=gpt-price-ui-fixture");
  const cny = page.locator('[data-price-bucket="CNY:token"]');
  const usd = page.locator('[data-price-bucket="USD:token"]');
  await expect(cny.locator(".pc-provider")).toHaveCount(2);
  await expect(usd.locator(".pc-provider")).toHaveCount(2);
  await expect(cny.locator(".pc-best strong")).toHaveText("¥2.40");
  await expect(usd.locator(".pc-best strong")).toHaveText("$0.36");
  const firstProvider = cny
    .locator(".pc-provider")
    .filter({
      has: page.locator(".pc-provider-title small", { hasText: "standard" }),
    })
    .first();
  await firstProvider.locator("summary").click();
  await firstProvider
    .locator("tr")
    .filter({ hasText: "premium" })
    .getByRole("button", { name: "选用此分组" })
    .click();
  await expect(
    cny.locator(".pc-provider-title small", { hasText: "premium" }),
  ).toHaveCount(1);
  await expect(
    cny
      .locator(".pc-provider")
      .filter({
        has: page.locator(".pc-provider-title small", { hasText: "premium" }),
      })
      .locator(".pc-total > strong"),
  ).toHaveText("¥36.00");
  await expect(page.locator(".pc-unverified")).not.toHaveAttribute("open", "");
  await page.locator(".pc-unverified > summary").click();
  await expect(page.locator(".pc-raw-provider").first()).toBeVisible();
  await page.locator(".pc-raw-provider > summary").first().click();
  await expect(page.locator(".pc-raw-provider").first()).toContainText(
    "输入 5× / 输出 5×",
  );
  await page
    .getByRole("textbox", { name: "搜索服务商或分组" })
    .fill("no-such-provider");
  await expect(page.locator(".relay-empty")).toContainText("没有匹配的中转站");
});

test("custom total token usage and cache rates produce real comparable costs", async ({
  page,
}) => {
  await page.goto("/pricing/");
  await chooseModel(page, "gpt-price-ui-fixture");
  await page.getByRole("button", { name: "自定义", exact: true }).click();
  await page
    .getByRole("spinbutton", { name: "输入缓存命中率（%）", exact: true })
    .fill("50");
  await expect(
    page.locator('[data-price-bucket="CNY:token"] .pc-best strong'),
  ).toHaveText("¥1.90");
  await expect(
    page.locator('[data-price-bucket="USD:token"] .pc-total small').first(),
  ).toHaveText("缺少缓存单价");
  await page
    .getByRole("spinbutton", { name: "输出 Token 总量", exact: true })
    .fill("0");
  await expect(
    page.locator('[data-price-bucket="CNY:token"] .pc-best strong'),
  ).toHaveText("¥0.50");
  await page
    .getByRole("spinbutton", { name: "输入 Token 总量", exact: true })
    .fill("");
  await expect(page.locator(".pc-usage-caption")).toContainText(
    "请输入有效的用量",
  );
  await expect(
    page.locator('[data-price-bucket="CNY:token"] .pc-best'),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "编程开发", exact: true }).click();
  await expect(
    page.locator('[data-price-bucket="CNY:token"] .pc-best strong'),
  ).toHaveText("¥12.00");
  await page.getByRole("button", { name: "按预算估算", exact: true }).click();
  await page
    .getByRole("spinbutton", { name: "我的预算", exact: true })
    .fill("12");
  await expect(
    page.locator('[data-price-bucket="CNY:token"] .pc-budget-result').first(),
  ).toContainText("600 万 Token");
  await expect(
    page.locator('[data-price-bucket="USD:token"] .pc-budget-result'),
  ).toHaveCount(0);
  await page
    .getByRole("combobox", { name: "预算币种", exact: true })
    .selectOption("USD");
  await expect(
    page.locator('[data-price-bucket="CNY:token"] .pc-budget-result'),
  ).toHaveCount(0);
  await expect(
    page.locator('[data-price-bucket="USD:token"] .pc-budget-result').first(),
  ).toBeVisible();
});

test("English mobile dark mode presents readable prices and preserves exact model variants", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("kugni.theme", "dark"));
  await page.goto("/en/pricing/?model=gpt-price-ui-fixture");
  await expect(page.locator(".pc-best").first()).toContainText(
    "Lowest cost for this workload",
  );
  await expect(page.locator(".pc-provider .pc-total").first()).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(2);
  await page.screenshot({
    path: "../verification/pricing-guided-mobile-dark-en.png",
    fullPage: true,
  });
  await page.goto("/en/pricing/?model=gpt-price-ui-fixture-mini");
  await expect(page.locator(".pc-provider")).toHaveCount(0);
  await expect(page.locator(".relay-empty")).toContainText(
    "Comparable prices are not yet available",
  );
});

test("known context tiers recalculate at the boundary without mixing long and short prices", async ({
  page,
}) => {
  await page.goto("/pricing/?model=gpt-tier-ui-fixture");
  await expect(page.locator(".pc-best strong")).toHaveText("¥3.60");
  await page.getByRole("button", { name: "自定义", exact: true }).click();
  const context = page.getByRole("spinbutton", {
    name: "单次输入上下文 Token",
    exact: true,
  });
  await context.fill("272000");
  await expect(page.locator(".pc-best strong")).toHaveText("¥3.60");
  await context.fill("272001");
  await expect(page.locator(".pc-best strong")).toHaveText("¥6.40");
  await expect(page.locator(".pc-tier-note")).toContainText("272,001 Token");
  await page
    .getByRole("spinbutton", { name: "输入缓存命中率（%）", exact: true })
    .fill("50");
  await expect(page.locator(".pc-best strong")).toHaveText("¥4.60");
});
