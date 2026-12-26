import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const avatar = "/uploads/0123456789abcdef0123456789abcdef.webp";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAbUlEQVR4nGM0jL7GQEvARFPTGUYtIAKMxgFBMBpEAx9ELESqOz5P48rd7xD2wXOfl2x/R2ULfv/5n9r6kGEkpiIWItWxsjDOrpaHsFvnPX/w/BeVLfg9cuOAcbROHv6RzDRqASEwGkQEAc2DCABZpxuXG9KuEwAAAABJRU5ErkJggg==",
  "base64",
);
async function memberFixture(page: Page, verified = true) {
  let user = {
    id: "member-fixture",
    name: "Member Fixture",
    email: "member@example.com",
    surface: "member",
    roleId: "member",
    roleName: "Member",
    permissions: [],
    status: "正常",
    created: "2026-11-25T01:00:00",
    profile: {
      avatar: "",
      bio: "",
      emailVerified: verified,
      notifications: { review: true, benefits: false },
    },
  };
  let unread = 1,
    balance = 10,
    claimed = false;
  const calls: { path: string; body: any }[] = [];
  const rows = [
    ["checkin", "每日签到", "daily", 5],
    ["daily-check", "每日检测", "daily", 3],
    ["browse-benefits", "浏览福利", "daily", 2],
    ["profile", "完善资料", "basic", 5],
    ["first-saved", "首次收藏", "basic", 3],
    ["first-check", "首次检测", "basic", 5],
    ["review", "发表点评", "advanced", 8],
    ["contribute", "贡献站点", "advanced", 20],
    ["invite", "邀请好友", "advanced", 77],
  ];
  await page.route("**/uploads/0123456789abcdef0123456789abcdef.webp", (r) =>
    r.fulfill({ contentType: "image/png", body: png }),
  );
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request(),
      path = new URL(request.url()).pathname.replace(/^\/api\/v1/, "");
    const body =
      request.method() === "GET" || path === "/uploads/"
        ? {}
        : request.postDataJSON();
    if (
      request.method() !== "GET" &&
      !path.startsWith("/analytics/") &&
      path !== "/uploads/"
    ) {
      calls.push({ path, body });
      expect(request.headers()["x-csrf-token"]).toBe("member-fixture-csrf");
    }
    let data: any;
    if (path === "/auth/session/") data = { user, csrf: "member-fixture-csrf" };
    else if (path === "/member/points/")
      data = {
        balance,
        summary: { todayEarned: 10, dailyCompleted: 3, dailyTotal: 3 },
        tasks: rows.map(([id, name, group, points]) => ({
          id,
          name,
          group,
          points,
          description: "Task description",
          href: "/tools/api-check/",
          status: group === "daily" ? "done" : "go",
        })),
        records: [
          {
            id: "real-ledger-id",
            title: "每日签到",
            amount: 5,
            date: "2026-11-26T17:30:00",
          },
        ],
        rewards: [
          {
            id: "fixture-reward",
            name: "Fixture Reward",
            cost: 3,
            stock: 1,
            status: "启用",
            deliveryMode: "自动发码",
          },
        ],
        redemptions: claimed
          ? [
              {
                id: "fixture-redemption",
                name: "Fixture Reward",
                status: "已发放",
                fulfillment: "fixture-code",
              },
            ]
          : [],
      };
    else if (path === "/member/invitations/")
      data = {
        code: user.id,
        rewardPoints: 77,
        earned: 77,
        items: [
          {
            name: "Invited Fixture",
            date: "2026-11-26T03:00:00",
            status: "已核验",
            points: 77,
          },
        ],
      };
    else if (path === "/member/notifications/")
      data = {
        unread,
        items: [
          {
            id: "fixture-notice",
            name: "审核结果",
            status: unread ? "未读" : "已读",
            body: "你的资料已通过审核。",
            path: "/account/submissions/",
            created: "2026-11-27T01:00:00",
          },
        ],
      };
    else if (
      path.startsWith("/member/notifications/") &&
      path.endsWith("/read/")
    ) {
      unread = 0;
      data = { ok: true };
    } else if (path === "/auth/profile/") {
      user = {
        ...user,
        name: body.name,
        profile: { ...user.profile, ...body },
      };
      data = user;
    } else if (path === "/uploads/") data = { url: avatar };
    else if (path === "/auth/email-change/code/")
      data = { ok: true, message: "验证码已发送至新邮箱" };
    else if (path === "/auth/email-change/confirm/") {
      user = { ...user, email: body.email };
      data = { ok: true, message: "邮箱已更换" };
    } else if (path === "/auth/password/") data = { ok: true };
    else if (path === "/auth/email-code/")
      data = { ok: true, message: "验证码已发送" };
    else if (path === "/auth/verify-email/") {
      user.profile.emailVerified = true;
      data = { ok: true };
    } else if (path === "/member/points/redeem/fixture-reward/") {
      balance -= 3;
      claimed = true;
      data = { ok: true, message: "权益已自动发放，请在兑换记录查看" };
    } else if (
      [
        "/member/favorites/",
        "/member/submissions/",
        "/tests/executions/",
      ].includes(path)
    )
      data = { items: [] };
    else if (path.startsWith("/analytics/")) data = { ok: true };
    else {
      await route.continue();
      return;
    }
    await route.fulfill({ json: data });
  });
  return { calls, png };
}

test("avatar, email replacement and real password forms submit their actual fields", async ({
  page,
}) => {
  const fixture = await memberFixture(page);
  await page.goto("/account/settings/");
  await expect(page.locator('#member-profile-form [name="name"]')).toHaveValue(
    "Member Fixture",
  );
  await page.locator("#member-avatar-upload").setInputFiles({
    name: "avatar.png",
    mimeType: "image/png",
    buffer: fixture.png,
  });
  await expect(page.locator(".member-avatar-editor img")).toHaveAttribute(
    "src",
    avatar,
  );
  await page.locator('[data-member-action="change-email"]').click();
  const change = page.locator("#member-email-change-form");
  await expect(change).toBeVisible();
  await change.locator('[name="currentPassword"]').fill("FixturePassword!2026");
  await change.locator('[name="newEmail"]').fill("changed@example.com");
  await change.locator('[data-member-action="email-change-code"]').click();
  await expect
    .poll(() =>
      fixture.calls.some((c) => c.path === "/auth/email-change/code/"),
    )
    .toBe(true);
  expect(
    fixture.calls.find((c) => c.path === "/auth/email-change/code/")!.body,
  ).toEqual({ email: "changed@example.com", current: "FixturePassword!2026" });
  await change.locator('[name="code"]').fill("123456");
  await change
    .getByRole("button", { name: "确认更换邮箱", exact: true })
    .click();
  await expect(page.locator(".member-security-row").first()).toContainText(
    "changed@example.com",
  );
  await expect(page.locator("#member-settings-panel")).not.toContainText(
    /预览|待接入|不会保存密码/,
  );
  const password = page.locator("#member-password-form");
  await expect(password.locator('[name="currentPassword"]')).toHaveAttribute(
    "minlength",
    "1",
  );
  await password
    .locator('[name="currentPassword"]')
    .fill("FixturePassword!2026");
  await password.locator('[name="newPassword"]').fill("UpdatedPassword!2026");
  await password
    .locator('[name="confirmPassword"]')
    .fill("UpdatedPassword!2026");
  await password.getByRole("button", { name: "保存密码" }).click();
  await expect
    .poll(() => fixture.calls.some((c) => c.path === "/auth/password/"))
    .toBe(true);
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({
    path: "../verification/member-security-complete.png",
    fullPage: true,
  });
});

test("points progress, configurable invitation reward and automatic redemption are connected", async ({
  page,
}) => {
  await memberFixture(page);
  await page.goto("/account/points/");
  await expect(page.locator("[data-points-balance]")).toHaveText("10");
  await expect(page.locator(".points-progress")).toContainText("3 / 3");
  await expect(page.locator(".points-today-earned")).toContainText("+10");
  await expect(page.locator(".points-task")).toHaveCount(9);
  await expect(
    page.locator('.points-task[data-points-task="invite"]'),
  ).toContainText("77");
  await page.locator('[data-points-tab="exchange"]').first().click();
  await page.locator('[data-points-redeem="fixture-reward"]').click();
  await page.locator('[data-points-confirm="fixture-reward"]').click();
  await expect(page.locator("[data-points-balance]")).toHaveText("7");
  await expect(page.locator(".points-delivery")).toContainText("fixture-code");
  await page.goto("/account/invitations/");
  await expect(page.locator(".member-invite-hero")).toContainText("77 积分");
  await expect(page.locator(".member-invite-steps")).toContainText(
    "核验后发放给邀请人",
  );
});

test("notification preferences, read states and mobile dark security stay usable", async ({
  page,
}) => {
  const fixture = await memberFixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("kugni.theme", "dark"));
  await page.goto("/account/settings/");
  await expect(page.locator('#member-profile-form [name="name"]')).toHaveValue(
    "Member Fixture",
  );
  await page
    .locator('[data-member-action="settings-tab"][data-value="notifications"]')
    .click();
  await expect(page.locator(".member-notice-list")).toContainText(
    "你的资料已通过审核",
  );
  await page.locator('#member-notifications-form [name="benefits"]').check();
  await page.getByRole("button", { name: "保存偏好" }).click();
  await expect
    .poll(() =>
      fixture.calls.some(
        (c) => c.path === "/auth/profile/" && c.body.notifications?.benefits,
      ),
    )
    .toBe(true);
  await page
    .locator('[data-member-action="notification-read"][data-value="all"]')
    .click();
  await expect(page.locator(".member-notice.is-unread")).toHaveCount(0);
  await page
    .locator('[data-member-action="settings-tab"][data-value="security"]')
    .click();
  await page.locator('[data-member-action="change-email"]').click();
  await expect(page.locator("#member-email-change-form")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "../verification/member-security-mobile-dark.png",
    fullPage: true,
  });
});

test("new administration modules and member settings read persisted APIs", async ({
  page,
}) => {
  const password = readFileSync("../api/.env", "utf8")
    .match(/^BOOTSTRAP_PASSWORD=(.+)$/m)![1]
    .trim();
  const logged = await page.request.post("/api/v1/auth/login/", {
    data: { email: "admin@kugni.com", password },
  });
  expect(logged.status()).toBe(200);
  const session = await logged.json();
  try {
    for (const path of [
      "/admin/points/rules/",
      "/admin/system/mail-deliveries/",
    ]) {
      await page.goto(path);
      await expect(page.locator(".admin-heading h1")).toBeVisible();
      await expect(page.locator(".admin-main .error-message")).toHaveCount(0);
    }
    const rules = await (
      await page.request.get("/api/v1/admin/records/points-rules/")
    ).json();
    expect(rules.total).toBe(9);
    await page.goto("/account/settings/");
    await expect(page.locator("#member-profile-form")).toBeVisible();
    await page
      .locator('[data-member-action="settings-tab"][data-value="security"]')
      .click();
    await expect(page.locator("#member-settings-panel")).not.toContainText(
      /预览|待接入/,
    );
  } finally {
    await page.request.post("/api/v1/auth/logout/", {
      headers: { "X-CSRF-Token": session.csrf },
    });
  }
});

test("English member security and point rules use readable translations", async ({
  page,
}) => {
  await memberFixture(page);
  await page.goto("/en/account/settings/");
  await expect(page.locator('#member-profile-form [name="name"]')).toHaveValue(
    "Member Fixture",
  );
  await page
    .locator('[data-member-action="settings-tab"][data-value="security"]')
    .click();
  await page.locator('[data-member-action="change-email"]').click();
  await expect(page.locator("#member-email-change-form")).toBeVisible();
  expect(await page.locator(".member-settings").innerText()).not.toMatch(
    /[\u3400-\u9fff]/u,
  );
  await page.goto("/en/account/points/");
  await expect(page.locator("[data-points-balance]")).toHaveText("10");
  expect(await page.locator(".points-page").innerText()).not.toMatch(
    /[\u3400-\u9fff]/u,
  );
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    "content",
    /noindex/,
  );
});

test("legacy email verification stays inside account security and updates its badge", async ({
  page,
}) => {
  await memberFixture(page, false);
  await page.goto("/account/settings/");
  await expect(page.locator('#member-profile-form [name="name"]')).toHaveValue(
    "Member Fixture",
  );
  await page
    .locator('[data-member-action="settings-tab"][data-value="security"]')
    .click();
  const verification = page.locator(
    "#member-settings-panel .member-email-verification",
  );
  await expect(verification).toBeVisible();
  await verification
    .getByRole("button", { name: "获取验证码", exact: true })
    .click();
  await verification.locator('[name="code"]').fill("123456");
  await verification
    .getByRole("button", { name: "验证邮箱", exact: true })
    .click();
  await expect(verification).toHaveCount(0);
  await expect(page.locator(".member-security-row").first()).toContainText(
    "已验证",
  );
});
