import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("free offers are server rendered, compact, searchable and split into three navigable sections", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  const response = await page.request.get("/free-resources/");
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain("https://www.kugni.com/free-resources/");
  expect(html).toContain("fr-table");
  await page.goto("/free-resources/");
  const listing = await (
    await page.request.get("/api/v1/public/free-resources/")
  ).json();
  await expect(page.locator(".fr-row")).toHaveCount(20);
  const images = [
    ...new Set<string>(
      listing.items
        .map((item: { image: string }) => item.image)
        .filter(Boolean),
    ),
  ];
  expect(images.length).toBeGreaterThan(20);
  for (const image of images) {
    expect(image).toMatch(/^\/uploads\/free-resources\//);
    const response = await page.request.get(image);
    expect(response.ok(), image).toBe(true);
    expect(response.headers()["content-type"]).toMatch(/^image\//);
  }
  const firstImage = page.locator(".fr-brand-image img").first();
  await firstImage.scrollIntoViewIfNeeded();
  await expect(firstImage).toBeVisible();
  await expect
    .poll(() =>
      firstImage.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  expect(
    (await page.locator(".fr-row").first().boundingBox())!.height,
  ).toBeLessThan(150);
  await expect(page.locator(".perk-grid")).toHaveCount(0);
  await page.screenshot({
    path: "../verification/free-resources-desktop.png",
    fullPage: true,
  });
  const firstName = await page.locator(".fr-platform h2").first().textContent();
  await page
    .locator('[data-action="free-resource-page"][data-value="2"]')
    .first()
    .click();
  await expect(page.locator(".fr-platform h2").first()).not.toHaveText(
    firstName!,
  );
  await page
    .locator('[data-action="free-resource-category"][data-value="每日福利"]')
    .click();
  await expect(page.locator(".fr-row")).toHaveCount(
    listing.items.filter(
      (item: { resourceCategory: string }) =>
        item.resourceCategory === "每日福利",
    ).length,
  );
  await page
    .locator('[data-action="free-resource-category"][data-value="all"]')
    .click();
  await page.getByLabel("搜索免费资源", { exact: true }).fill("OpenRouter");
  await expect(page.locator(".fr-row")).not.toHaveCount(0);
  expect(await page.locator(".fr-row").count()).toBeLessThan(20);
  await page.locator(".fr-rules>summary").first().click();
  await expect(
    page.locator(".fr-rules[open]").first().locator("dl"),
  ).toBeVisible();
  await page.getByLabel("搜索免费资源", { exact: true }).fill("");
  await page.locator('[data-nav-group="free-resources"]').hover();
  await expect(page.locator("#free-resources-nav-menu")).toBeVisible();
  await expect(page.locator("#free-resources-nav-menu a")).toHaveCount(3);
  await page
    .locator('#free-resources-nav-menu a[href="/free-resources/giveaways/"]')
    .click();
  await expect(page).toHaveURL(/\/free-resources\/giveaways\//);
  await expect(page.locator("h1")).toContainText("免费抽奖");
  await expect(page.locator(".lottery-pool")).toBeVisible();
  await expect(page.locator(".fr-row")).toHaveCount(0);
  await page
    .locator('.lottery-sections a[href="/free-resources/redeem-codes/"]')
    .click();
  await expect(page.locator("h1")).toContainText("免费兑换码");
  await page.goto("/benefits/");
  await expect(page).toHaveURL(/\/free-resources\/$/);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../verification/free-resources-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "切换明暗主题" }).click();
  await page.screenshot({
    path: "../verification/free-resources-mobile-dark.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: "../verification/free-resources-dark.png",
    fullPage: true,
  });
  await page.goto("/en/free-resources/giveaways/");
  await expect(page.locator("h1")).toContainText("Free giveaways");
  expect(errors).toEqual([]);
});

test("admin maintains public redemption codes with existing RBAC and form controls", async ({
  page,
  context,
}) => {
  const password = readFileSync("../api/.env", "utf8")
    .match(/^BOOTSTRAP_PASSWORD=(.+)$/m)![1]
    .trim();
  const login = await page.request.post("/api/v1/auth/login/", {
    data: { email: "admin@kugni.com", password },
  });
  expect(login.ok()).toBe(true);
  const session = await login.json();
  const name = "免费资源浏览器验证 " + Date.now();
  let id = "";
  const base = "/api/v1/admin/records/free-codes/";
  try {
    await page.goto("/admin/content/free-codes/");
    await page
      .getByRole("button", { name: "新增免费兑换码", exact: true })
      .click();
    await page.locator("#field-name").fill(name);
    await page.locator("#field-resourceCategory").click();
    await page.getByRole("option", { name: "新人福利", exact: true }).click();
    await page
      .locator("#field-benefit")
      .fill("本地浏览器功能检查用公开测试码，完成后删除。");
    await page.locator("#field-url").fill("https://example.com/?ref=preserved");
    await page.locator("#field-code").fill("LOCAL-PUBLIC-TEST");
    await page
      .locator('.content-image-field input[type="file"]')
      .setInputFiles({
        name: "resource.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
      });
    await expect(page.locator(".content-image-upload img")).toHaveAttribute(
      "src",
      /^\/uploads\//,
    );
    await page.getByRole("button", { name: "保存并更新", exact: true }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    id = (
      await (
        await page.request.get(base + "?q=" + encodeURIComponent(name))
      ).json()
    ).items[0].id;
    const row = page.locator("tbody tr").filter({ hasText: name });
    await expect(row).toContainText("新人福利");
    await row.getByRole("button", { name: "编辑", exact: true }).click();
    await page.locator("#field-code").fill("LOCAL-PUBLIC-UPDATED");
    await expect(page.locator(".content-image-upload img")).toBeVisible();
    await page.getByRole("button", { name: "保存并更新", exact: true }).click();
    await page.goto("/free-resources/redeem-codes/");
    await expect(async () => {
      await page.reload();
      await expect(page.locator(".fr-public-code")).toContainText(
        "LOCAL-PUBLIC-UPDATED",
      );
    }).toPass({ timeout: 15000 });
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.locator(".fr-public-code button").click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "LOCAL-PUBLIC-UPDATED",
    );
    await expect(page.locator(".fr-claim")).toHaveAttribute(
      "href",
      "https://example.com/?ref=preserved",
    );
  } finally {
    if (!id)
      id =
        (
          await (
            await page.request.get(base + "?q=" + encodeURIComponent(name))
          ).json()
        ).items?.[0]?.id || "";
    if (id)
      await page.request.post(base + id + "/actions/delete/", {
        headers: { "x-csrf-token": session.csrf },
        data: {},
      });
  }
});
