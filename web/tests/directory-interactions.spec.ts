import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/public/advertising/", (route) =>
    route.fulfill({
      json: {
        rankTop: [],
        sponsor: [],
        footer: [],
        listTop: [
          {
            id: "directory-readonly-preview",
            name: "只读赞助预览",
            description: "浏览器夹具",
            placement: "list_top",
            target: "https://example.com/?aff=kept",
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/public/advertising/events/", (route) =>
    route.fulfill({ json: { ok: true } }),
  );
});

for (const width of [1440, 390]) {
  test(`sponsors close only for this page view; directory interactions ${width}`, async ({
    page,
    context,
    request,
  }) => {
    await page.setViewportSize({ width, height: 950 });
    await page.goto("/stations/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "关闭赞助区" }).click();
    await expect(page.locator(".partner-section")).toHaveCount(0);
    await page.locator('[data-action="view"][data-value="grid"]').click();
    await expect(page.locator(".partner-section")).toHaveCount(0);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("button", { name: "关闭赞助区" }),
    ).toBeVisible();
    await page.locator('[data-action="view"][data-value="list"]').click();
    const row = page.locator(".service-ledger tbody tr").first();
    const name = row.locator(".table-name");
    const id = await name.getAttribute("data-station-id");
    const { items } = await (
      await request.get("/api/v1/public/stations/?page_size=100")
    ).json();
    const station = items.find((station: { id: string }) => station.id === id);
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      )
      .toBe(true);
    await expect(name).toHaveAttribute(
      "href",
      station.registerUrl || station.domain,
    );
    await expect(name).toHaveAttribute("target", "_blank");
    await name.hover();
    await expect(name.locator(".station-external-arrow")).toHaveCSS(
      "opacity",
      "1",
    );
    // No third-party network traffic or provider account actions.
    await context.route(station.registerUrl || station.domain, (route) =>
      route.fulfill({ body: "<title>Outbound fixture</title>" }),
    );
    const popupPromise = page.waitForEvent("popup");
    await name.click();
    const popup = await popupPromise;
    await expect(popup).toHaveURL(station.registerUrl || station.domain);
    await popup.close();
    expect(new URL(page.url()).pathname).toBe("/stations/");
    await row.locator('[data-action="compare"]').click();
    expect(new URL(page.url()).pathname).toBe("/stations/");
    await row.locator(".lowest-rate-cell").click({ position: { x: 5, y: 5 } });
    await expect(page).toHaveURL(new RegExp("/stations/" + station.slug + "/"));
    await expect(page.locator("h1")).toHaveText(station.name);
  });
}

test("full homepage directory retains selected category and language", async ({
  page,
}) => {
  for (const prefix of ["", "/en"]) {
    const loaded = page.waitForResponse(
      (response) =>
        response.url().includes("/public/advertising/") && response.ok(),
    );
    await page.goto(prefix + "/", { waitUntil: "domcontentloaded" });
    const category = page.locator('[data-action="home-category"]').nth(2);
    await expect(page.locator('.header [data-action="theme"]')).toHaveCount(1);
    // The advertising response signals that client effects have mounted.
    await loaded;
    await category.click();
    await expect(category).toHaveAttribute("aria-pressed", "true");
    const complete = page.locator(".home-directory-more a");
    await expect(complete).toHaveAttribute(
      "href",
      new RegExp("^" + prefix + "/stations/categories/"),
    );
    await expect(page.locator('.station-pagination a[rel="next"]')).toHaveCount(
      0,
    );
    await complete.click();
    await expect(page).toHaveURL(new RegExp(prefix + "/stations/categories/"));
  }
});

test("station editor exposes ordering and benefit configuration without saving", async ({
  page,
  baseURL,
}) => {
  test.skip(!baseURL?.includes("127.0.0.1:3001"), "Local admin login only");
  const password = readFileSync("../api/.env", "utf8")
    .match(/^BOOTSTRAP_PASSWORD=(.+)$/m)![1]
    .trim();
  await page.goto("/admin/login/");
  await page.getByLabel("登录邮箱", { exact: true }).fill("admin@kugni.com");
  await page.getByLabel("登录密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard\//);
  await page.goto("/admin/stations/");
  await page.getByRole("button", { name: "编辑", exact: true }).first().click();
  await expect(page.getByLabel("列表排序", { exact: true })).toBeVisible();
  await expect(page.getByLabel("列表福利文案", { exact: true })).toBeVisible();
});
