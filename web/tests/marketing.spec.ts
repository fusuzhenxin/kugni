import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const password = readFileSync("../api/.env", "utf8")
  .match(/^BOOTSTRAP_PASSWORD=(.+)$/m)![1]
  .trim();
const icon = "/uploads/0123456789abcdef0123456789abcdef.webp";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAbUlEQVR4nGM0jL7GQEvARFPTGUYtIAKMxgFBMBpEAx9ELESqOz5P48rd7xD2wXOfl2x/R2ULfv/5n9r6kGEkpiIWItWxsjDOrpaHsFvnPX/w/BeVLfg9cuOAcbROHv6RzDRqASEwGkQEAc2DCABZpxuXG9KuEwAAAABJRU5ErkJggg==",
  "base64",
);
const notice = {
  name: "开发者奖品上新",
  body: "新奖品现已开放兑换。\n每份可领取两枚兑换码。",
  date: "2026-11-27",
  theme: "品牌蓝",
  buttonText: "去兑换",
  buttonUrl: "/account/points/",
  version: "marketing-v1",
  delaySeconds: 0.2,
  repeatMode: "同一版本仅一次",
  repeatHours: 24,
  scope: "全部公开页面",
};

async function admin(page: Page) {
  const response = await page.request.post("/api/v1/auth/login/", {
    data: { email: "admin@kugni.com", password },
  });
  expect(response.status()).toBe(200);
}
async function image(page: Page) {
  await page.route("**" + icon, (r) =>
    r.fulfill({ contentType: "image/png", body: png }),
  );
  await page.route("**/api/v1/uploads/", (r) =>
    r.fulfill({ status: 201, json: { url: icon } }),
  );
}
async function choose(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("announcement editor previews unsaved changes, uploads and saves popup rules", async ({
  page,
}) => {
  await admin(page);
  await image(page);
  let saved: any,
    writes = 0;
  let record: any = {
    ...notice,
    id: "site-announcement-main",
    status: "停用",
    version: 1,
  };
  await page.route(
    "**/api/v1/admin/records/site-announcement/**",
    async (r) => {
      if (r.request().method() === "PATCH") {
        writes++;
        saved = r.request().postDataJSON().values;
        record = { ...record, ...saved, version: 2 };
        return r.fulfill({ json: record });
      }
      return r.fulfill({
        json: { items: [record], total: 1, page: 1, pageSize: 15 },
      });
    },
  );
  await page.goto("/admin/content/announcement/");
  await page.getByLabel("公告标题", { exact: true }).fill("新的双码奖品上线");
  await expect(page.locator(".announcement-preview-stage h2")).toHaveText(
    "新的双码奖品上线",
  );
  expect(writes).toBe(0);
  await page.getByLabel("启用弹窗公告", { exact: true }).check();
  expect(
    await page
      .getByLabel("启用弹窗公告", { exact: true })
      .evaluate((el) => getComputedStyle(el).backgroundColor),
  ).not.toBe("rgba(0, 0, 0, 0)");
  await choose(page, "重复弹出规则", "每隔一段时间");
  await page.getByLabel("重复间隔（小时）", { exact: true }).fill("6");
  await page.getByLabel("进入页面后延迟（秒）", { exact: true }).fill("3");
  await page
    .locator('.content-image-upload input[type="file"]')
    .setInputFiles({ name: "notice.png", mimeType: "image/png", buffer: png });
  await expect(
    page.locator(".announcement-preview-stage .announcement-mark img"),
  ).toHaveAttribute("src", icon);
  await page.getByRole("button", { name: "在弹窗中预览", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "公告弹窗预览" });
  await expect(preview).toBeVisible();
  await preview.getByRole("button", { name: "知道了", exact: true }).click();
  expect(writes).toBe(0);
  await page.getByRole("button", { name: "保存公告", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("公告已保存");
  expect(saved).toMatchObject({
    name: "新的双码奖品上线",
    repeatHours: 6,
    delaySeconds: 3,
    status: "启用",
    icon,
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: "../verification/announcement-editor.png",
    fullPage: true,
  });
});

test("reward editor previews the actual card and imports multiple codes per redemption", async ({
  page,
}) => {
  await admin(page);
  await image(page);
  let saved: any;
  await page.route("**/api/v1/admin/records/rewards/**", async (r) => {
    if (r.request().method() === "POST") {
      saved = r.request().postDataJSON().values;
      const { codes, ...data } = saved;
      return r.fulfill({
        status: 201,
        json: { ...data, id: "new-reward", version: 1, availableCodes: 4 },
      });
    }
    return r.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 15 } });
  });
  await page.goto("/admin/points/rewards/");
  await page.getByRole("button", { name: "新增积分好礼", exact: true }).click();
  const dialog = page.locator("dialog[open]");
  await dialog.getByLabel("奖品名称", { exact: true }).fill("双码开发者体验包");
  await dialog.getByLabel("品牌", { exact: true }).fill("KUGNI Partner");
  await dialog.getByLabel("角标", { exact: true }).fill("站长赞助");
  await dialog
    .getByLabel("奖品说明", { exact: true })
    .fill("一份奖品包含两枚独立兑换码。");
  await dialog.getByLabel("所需积分", { exact: true }).fill("40");
  await choose(page, "发放方式", "自动发码");
  await dialog.getByLabel("每次发放兑换码数量", { exact: true }).fill("2");
  await dialog
    .getByLabel("追加兑换码", { exact: true })
    .fill("fixture-A\nfixture-B\nfixture-C\nfixture-D");
  await dialog
    .locator('.content-image-upload input[type="file"]')
    .first()
    .setInputFiles({ name: "reward.png", mimeType: "image/png", buffer: png });
  await expect(dialog.locator(".reward-store-card h3")).toHaveText(
    "双码开发者体验包",
  );
  await expect(dialog.locator(".reward-store-card")).toContainText("剩余 2 份");
  await expect(dialog.locator(".reward-store-card")).toContainText(
    "每份含 2 枚兑换码",
  );
  await expect(dialog.locator(".reward-store-card button")).toBeDisabled();
  expect(
    await dialog
      .locator(".reward-store-card footer")
      .evaluate((el) => getComputedStyle(el).position),
  ).toBe("static");
  await dialog.locator(".admin-dialog-body").evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.screenshot({
    path: "../verification/reward-editor.png",
    fullPage: true,
  });
  await dialog.getByRole("button", { name: "保存并更新", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(saved).toMatchObject({
    name: "双码开发者体验包",
    cost: 40,
    codesPerRedemption: 2,
    icon,
  });
  expect(saved.codes.split("\n")).toHaveLength(4);
});

test("announcement delay, dismissal, version updates and cooldown follow configuration", async ({
  page,
}) => {
  let current = { ...notice };
  await page.route("**/api/v1/public/announcement/", (r) =>
    r.fulfill({ json: { announcement: current } }),
  );
  await page.goto("/");
  const popup = page.locator(".site-announcement-dialog[open]");
  await expect(popup).toBeVisible();
  await expect(
    popup.getByRole("link", { name: "去兑换", exact: true }),
  ).toHaveAttribute("href", "/account/points/");
  await popup.getByRole("button", { name: "知道了", exact: true }).click();
  await page.reload();
  await expect(page.locator(".site-announcement-dialog")).toHaveCount(1);
  await expect(popup).toHaveCount(0);
  current = {
    ...current,
    version: "marketing-v2",
    repeatMode: "每隔一段时间",
    repeatHours: 6,
  };
  await page.reload();
  await expect(popup).toBeVisible();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.locator(".site-announcement-dialog")).toHaveCount(1);
  await expect(popup).toHaveCount(0);
  await page.evaluate(() =>
    localStorage.setItem(
      "kugni:announcement:marketing-v2",
      String(Date.now() - 7 * 3600000),
    ),
  );
  await page.reload();
  await expect(popup).toBeVisible();
});

test("mobile dark announcement localizes the CTA and fits the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("kugni.theme", "dark"));
  await page.route("**/api/v1/public/announcement/", (r) =>
    r.fulfill({
      json: { announcement: { ...notice, buttonText: "我的积分" } },
    }),
  );
  await page.goto("/en/");
  const popup = page.locator(".site-announcement-dialog[open]");
  await expect(popup).toBeVisible();
  await expect(popup.getByRole("link")).toHaveAttribute(
    "href",
    "/en/account/points/",
  );
  const box = await popup.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(391);
  await page.screenshot({
    path: "../verification/announcement-mobile-dark.png",
  });
  await popup.getByRole("button", { name: "Got it", exact: true }).click();
  await page.goto("/en/auth/login/");
  await expect(page.locator(".site-announcement-dialog[open]")).toHaveCount(0);
});

test("member can read and copy every delivered code and only submits redemption once", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  let redeemed = false,
    submissions = 0;
  const reward = {
    id: "bundle-reward",
    name: "双码开发者体验包",
    brand: "Partner",
    description: "两枚独立码",
    cost: 20,
    stock: 2,
    status: "启用",
    deliveryMode: "自动发码",
    codesPerRedemption: 2,
    dailyLimit: 3,
    perUserLimit: 2,
    available: true,
  };
  const user = {
    id: "marketing-member",
    name: "Member",
    email: "member@example.com",
    surface: "member",
    profile: { emailVerified: true },
    permissions: [],
  };
  await page.route("**/api/v1/**", async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith("/auth/session/"))
      return r.fulfill({ json: { user, csrf: "marketing-csrf" } });
    if (path.endsWith("/member/points/"))
      return r.fulfill({
        json: {
          balance: redeemed ? 80 : 100,
          tasks: [],
          records: [],
          summary: {},
          rewards: [reward],
          redemptions: redeemed
            ? [
                {
                  id: "my-bundle",
                  rewardId: reward.id,
                  name: reward.name,
                  status: "已发放",
                  day: "2026-11-27",
                  codes: [
                    { value: "fixture-code-one" },
                    { value: "fixture-code-two" },
                  ],
                  instructions: "分别使用",
                  redemptionUrl: "https://provider.example/redeem",
                },
              ]
            : [],
        },
      });
    if (path.endsWith("/member/invitations/"))
      return r.fulfill({ json: { items: [] } });
    if (path.endsWith("/member/notifications/"))
      return r.fulfill({ json: { items: [], unread: 0 } });
    if (
      ["/member/favorites/", "/member/submissions/", "/tests/executions/"].some(
        (p) => path.endsWith(p),
      )
    )
      return r.fulfill({ json: { items: [] } });
    if (path.endsWith("/member/points/redeem/bundle-reward/")) {
      submissions++;
      await new Promise((resolve) => setTimeout(resolve, 150));
      redeemed = true;
      return r.fulfill({ json: { message: "兑换已发放" } });
    }
    if (path.endsWith("/public/announcement/"))
      return r.fulfill({ json: { announcement: null } });
    if (r.request().method() !== "GET" && !path.includes("/analytics/"))
      throw new Error("Unexpected write: " + path);
    return r.continue();
  });
  await page.goto("/account/points/");
  await page.locator('[data-points-tab="exchange"]').first().click();
  await page.locator('[data-points-redeem="bundle-reward"]').click();
  await expect(page.locator("dialog[open]")).toContainText("2 枚兑换码");
  await page.locator("[data-points-confirm]").dblclick();
  await expect(page.locator(".points-delivery")).toHaveCount(1);
  expect(submissions).toBe(1);
  await page.locator(".points-delivery summary").click();
  await expect(page.locator(".points-delivery-code code")).toHaveText([
    "fixture-code-one",
    "fixture-code-two",
  ]);
  await page.getByRole("button", { name: "复制", exact: true }).first().click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "fixture-code-one",
  );
  await page
    .getByRole("button", { name: "复制全部兑换码", exact: true })
    .click();
  expect(
    (await page.evaluate(() => navigator.clipboard.readText())).replace(
      /\r\n/g,
      "\n",
    ),
  ).toBe("fixture-code-one\nfixture-code-two");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(391);
  await page.screenshot({
    path: "../verification/reward-delivery-mobile.png",
    fullPage: true,
  });
});
