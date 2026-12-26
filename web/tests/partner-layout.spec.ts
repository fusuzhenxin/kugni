import { expect, test } from "@playwright/test";

const longName =
  "欢迎大家来到Sicoding，助您用AI赋能属于自己的世界！目前本站全面支持Codex、Claude、Gemini、Grok系列，稳定、满血、高性价比，欢迎使用并领取免费体验额度。";
const item = (index: number) => ({
  id: `layout-fixture-${index}`,
  name: index ? "品牌名称" : longName,
  description:
    "多模型 API 服务，为开发者提供稳定连接与接入体验。支持常用模型，查看官方说明了解价格和使用范围。",
  body: "界面布局测试，不会保存为正式投放。",
  placement: "list_top",
  target: "https://example.invalid/",
  start: "2026-12-01",
  end: "2026-12-25",
  status: "投放中",
  displayStatus: "在投",
  domain: "example.invalid",
  impressions: 0,
  clicks: 0,
  ctr: 0,
});

for (const width of [1440, 1912, 390])
  test(`sponsor panel aligns with list and uses full-size cards ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.route("**/api/v1/public/advertising/", (r) =>
      r.fulfill({
        json: {
          rankTop: [],
          sponsor: [],
          footer: [],
          listTop: Array.from({ length: 4 }, (_, i) => item(i)),
        },
      }),
    );
    await page.route("**/api/v1/public/advertising/events/", (r) =>
      r.fulfill({ json: { ok: true } }),
    );
    await page.goto("/stations/");
    const panel = page.locator(".partner-panel"),
      cards = panel.locator(".partner-card");
    await expect(cards).toHaveCount(4);
    const box = await panel.boundingBox(),
      list = await page.locator(".service-ledger").boundingBox();
    expect(Math.abs(box!.x - list!.x)).toBeLessThan(1);
    expect(Math.abs(box!.width - list!.width)).toBeLessThan(1);
    const sizes = await cards.evaluateAll((nodes) =>
      nodes.map((n) => ({
        width: n.getBoundingClientRect().width,
        height: n.getBoundingClientRect().height,
      })),
    );
    if (width >= 1440) {
      expect(sizes[0].width).toBeGreaterThan(width === 1912 ? 275 : 235);
      expect(
        Math.max(...sizes.map((x) => x.height)) -
          Math.min(...sizes.map((x) => x.height)),
      ).toBeLessThan(1);
    }
    expect(
      await cards
        .first()
        .locator("strong")
        .evaluate((n) => getComputedStyle(n).whiteSpace),
    ).toBe("normal");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `verification/partner-panel-${width}.png`,
      fullPage: false,
      animations: "disabled",
    });
  });

test("long campaign title does not widen table or stack action buttons", async ({
  page,
  baseURL,
}) => {
  test.skip(
    !baseURL?.includes("127.0.0.1") || !process.env.KUGNI_LAYOUT_ADMIN_PASSWORD,
    "Local read-only administration fixture",
  );
  const login = await page.request.post("/api/v1/auth/login/", {
    data: {
      email: "admin@kugni.com",
      password: process.env.KUGNI_LAYOUT_ADMIN_PASSWORD,
    },
  });
  expect(login.status()).toBe(200);
  await page.route("**/api/v1/admin/advertising/?*", (r) =>
    r.fulfill({
      json: {
        items: [
          item(0),
          {
            ...item(1),
            status: "已暂停",
            displayStatus: "已暂停",
            paused: true,
          },
        ],
        summary: { 在投: 2 },
        slots: [],
        expiring: [],
        today: "2026-12-01",
      },
    }),
  );
  await page.setViewportSize({ width: 1912, height: 1000 });
  await page.goto("/admin/advertising/campaigns/");
  const table = page.locator(".advert-campaign-table");
  await expect(table.locator("tbody tr")).toHaveCount(2);
  const layout = await table.evaluate((n) => ({
    width: n.getBoundingClientRect().width,
    available:
      n.parentElement!.clientWidth *
      (Number(getComputedStyle(document.documentElement).zoom) || 1),
    rows: [...n.querySelectorAll("tbody tr")].map((row) => ({
      height: row.getBoundingClientRect().height,
      buttons: [...row.querySelectorAll("button")].map(
        (b) => b.getBoundingClientRect().y,
      ),
    })),
  }));
  expect(layout.width).toBeLessThanOrEqual(layout.available + 1);
  for (const row of layout.rows) {
    expect(row.height).toBeLessThan(95);
    expect(Math.max(...row.buttons) - Math.min(...row.buttons)).toBeLessThan(2);
  }
  const title = table.locator(".campaign-identity-copy b").first();
  await expect(title).toHaveAttribute("title", longName);
  expect(await title.evaluate((n) => n.scrollWidth > n.clientWidth)).toBe(true);
  await page.screenshot({
    path: "verification/partner-admin-long-title.png",
    fullPage: false,
    animations: "disabled",
  });
});
