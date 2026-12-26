import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("lottery is independent, server rendered, usable on mobile and has real demo entry records", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.request.get("/free-resources/giveaways/");
  const html = await response.text();
  expect(response.ok()).toBe(true);
  expect(html).toContain("AI 额度体验抽奖");
  expect(html).toContain("https://www.kugni.com/free-resources/giveaways/");
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto("/free-resources/giveaways/");
  await expect(page.locator(".lottery-pool")).toBeVisible();
  await expect(page.locator(".fr-table")).toHaveCount(0);
  await expect(page.locator(".lottery-demo")).toContainText("不扣积分");
  await expect(page.locator(".lottery-primary")).toContainText("登录后参与");
  await page.screenshot({
    path: "../verification/lottery-desktop.png",
    fullPage: true,
  });
  await page.getByRole("tab", { name: "我的记录", exact: true }).click();
  await expect(page.getByRole("link", { name: "登录查看记录" })).toBeVisible();
  await page.getByRole("tab", { name: "历史开奖", exact: true }).click();
  await expect(page.locator(".lottery-history")).toBeVisible();
  await page.getByRole("tab", { name: "当前轮次", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../verification/lottery-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "切换明暗主题" }).click();
  await page.screenshot({
    path: "../verification/lottery-mobile-dark.png",
    fullPage: true,
  });

  const password = readFileSync("../api/.env", "utf8")
    .match(/^BOOTSTRAP_PASSWORD=(.+)$/m)![1]
    .trim();
  expect(
    (
      await page.request.post("/api/v1/auth/login/", {
        data: { email: "admin@kugni.com", password },
      })
    ).ok(),
  ).toBe(true);
  const before = await (
    await page.request.get("/api/v1/member/lottery/")
  ).json();
  await page.reload();
  const own = before.entries.filter(
    (item: { roundId: string }) => item.roundId === "lottery-demo-round",
  );
  if (!own.length) {
    await page.getByRole("button", { name: /立即参与抽奖/ }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "参与成功" }),
    ).toBeVisible();
  }
  const after = await (
    await page.request.get("/api/v1/member/lottery/")
  ).json();
  expect(after.balance).toBe(before.balance);
  await page.getByRole("tab", { name: "我的记录", exact: true }).click();
  await expect(
    page.locator(".lottery-records .lottery-tickets"),
  ).not.toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/admin/content/free-resources/");
  await expect(page.locator("h1")).toHaveText("免费羊毛管理");
  await page.getByRole("combobox", { name: "资源分类筛选" }).click();
  await page.getByRole("option", { name: "每日福利", exact: true }).click();
  await expect(async () => {
    const rows = page.locator("tbody tr");
    expect(await rows.count()).toBeGreaterThan(0);
    for (const row of await rows.all())
      await expect(row).toContainText("每日福利");
  }).toPass();
  await page.screenshot({
    path: "../verification/free-resources-admin-filter.png",
    fullPage: true,
  });
  await page.goto("/admin/content/lottery/");
  await expect(page.locator("h1")).toHaveText("免费抽奖管理");
  await expect(page.locator("tbody")).toContainText("AI 额度体验抽奖");
  await page.getByRole("button", { name: "新增免费抽奖", exact: true }).click();
  await expect(page.locator(".workspace-datetime")).toHaveCount(4);
  await page.locator("#field-startsAt").click();
  await expect(
    page.locator(".workspace-date-panel:popover-open"),
  ).toBeVisible();
  await page.screenshot({
    path: "../verification/lottery-admin-editor.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
});
