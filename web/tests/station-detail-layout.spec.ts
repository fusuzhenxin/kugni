import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("station detail uses live monitoring and links exact reports, with responsive expandable sections", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.goto("/stations/aruhub/");
  const detail = page.locator(".sd-page");
  await expect(detail).toBeVisible();
  const station = await (
    await page.request.get("/api/v1/public/stations/aruhub/")
  ).json();
  await expect(page.locator(".sd-stats>div").first()).toContainText(
    String(station.testEvidence.total30),
  );
  await expect(page.locator(".sd-sidebar .sd-info")).toBeVisible();
  await expect(page.locator(".sd-channel-row")).toHaveCount(
    Math.min(5, station.channelSnapshot.channels.length),
  );
  await expect(page.locator(".sd-model-report").first()).toHaveAttribute(
    "href",
    station.testEvidence.models[0].latest.href,
  );
  await page.screenshot({
    path: "../verification/station-detail-desktop.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "收起资料栏", exact: true }).click();
  await expect(page.locator(".sd-sidebar")).toBeHidden();
  await page.getByRole("button", { name: "显示资料栏", exact: true }).click();
  await expect(page.locator(".sd-sidebar")).toBeVisible();
  await page
    .getByRole("button", { name: "模型与价格", exact: false })
    .first()
    .click();
  await expect(
    page.locator('[data-detail-section="models-heading"]'),
  ).toHaveAttribute("open", "");
  await expect(page.locator("#source-model-browser table")).toBeVisible();
  await page.locator('[data-detail-section="models-heading"]>summary').click();
  await page
    .locator('[data-action="detail-test-tab"][data-value="fingerprint"]')
    .click();
  await expect(
    page.locator('[data-detail-test-panel="interface"]'),
  ).toBeHidden();
  await expect(
    page.locator('[data-detail-test-panel="fingerprint"]'),
  ).toBeVisible();
  await page
    .locator('[data-action="detail-test-tab"][data-value="all"]')
    .click();
  await page.locator("[data-detail-channel]").selectOption({ index: 1 });
  await expect(page.locator(".sd-channel-row")).toHaveCount(1);
  await page.locator("[data-detail-channel]").selectOption("");
  await expect(page.locator(".sd-channel-row")).toHaveCount(
    Math.min(5, station.channelSnapshot.channels.length),
  );
  await page
    .getByRole("button", { name: "站点公告", exact: false })
    .first()
    .click();
  await expect(
    page.locator('[data-detail-section="updates-heading"]'),
  ).toHaveAttribute("open", "");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../verification/station-detail-mobile.png",
    fullPage: true,
  });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
    (document.querySelector(".public-site") as HTMLElement).dataset.theme =
      "dark";
  });
  await page.screenshot({
    path: "../verification/station-detail-mobile-dark.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.screenshot({
    path: "../verification/station-detail-dark.png",
    fullPage: true,
  });
  await page.locator(".sd-model-report").first().click();
  await expect(page).toHaveURL(
    new RegExp(station.testEvidence.models[0].latest.href),
  );
  expect(errors).toEqual([]);
});

test("detail comments preserve drafts and submit to the existing review moderation API", async ({
  page,
}) => {
  const password = readFileSync("../api/.env", "utf8")
    .match(/^BOOTSTRAP_PASSWORD=(.+)$/m)![1]
    .trim();
  const login = await page.request.post("/api/v1/auth/login/", {
    data: { email: "admin@kugni.com", password },
  });
  expect(login.ok()).toBe(true);
  let posted: { body: string; rating: number } | undefined;
  await page.route("**/api/v1/member/reviews/*/", async (route) => {
    posted = route.request().postDataJSON();
    await route.fulfill({
      json: { id: "preview-moderated", status: "待审核" },
    });
  });
  await page.goto("/stations/aruhub/");
  await expect(
    page.getByRole("link", { name: "登录", exact: true }),
  ).toHaveCount(0);
  const form = page.locator("#review-form");
  await form
    .locator("label")
    .filter({ has: page.locator('input[name="rating"][value="4"]') })
    .click();
  await form
    .getByLabel("评价内容")
    .fill("接入体验比较方便，希望继续完善渠道检测记录。");
  await page.locator("[data-detail-channel]").selectOption({ index: 1 });
  await expect(form.getByLabel("评价内容")).toHaveValue(
    "接入体验比较方便，希望继续完善渠道检测记录。",
  );
  await expect(
    form.getByRole("radio", { name: "4 星", exact: true }),
  ).toBeChecked();
  await form.getByRole("button", { name: "发布评价", exact: true }).click();
  await expect
    .poll(() => posted)
    .toEqual({
      body: "接入体验比较方便，希望继续完善渠道检测记录。",
      rating: 4,
    });
  await expect(form.getByLabel("评价内容")).toHaveValue("");
});

test("English detail retains server-rendered content and canonical URLs", async ({
  page,
}) => {
  const response = await page.request.get("/en/stations/aruhub/");
  const html = await response.text();
  expect(html).toContain("Runtime status and trends");
  expect(html).toContain("https://www.kugni.com/en/stations/aruhub/");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/stations/aruhub/");
  await expect(
    page.getByRole("heading", {
      name: "Runtime status and trends",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".sd-stats")).toContainText(
    "Scored tests in 30 days",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});
