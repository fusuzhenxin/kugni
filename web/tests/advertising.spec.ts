import { expect, test } from "@playwright/test";

// This suite uses only the isolated advertising preview DB on ports 3002/8002.
// Never point it at production: it exercises order and campaign mutations.
test.beforeEach(async ({ baseURL }) => {
  test.skip(
    !baseURL?.includes("127.0.0.1:3002"),
    "Isolated advertising preview required",
  );
});

for (const width of [1440, 390]) {
  test(`live placements, public exclusion, close and dark theme ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/");
    await expect(page.locator("tr.partner-rank-row")).toHaveCount(1);
    const adRow = page.locator("tr.partner-rank-row");
    const sid = await adRow
      .locator(".table-name")
      .getAttribute("data-station-id");
    await expect(
      page.locator(`.service-ledger .table-name[data-station-id="${sid}"]`),
    ).toHaveCount(1);
    await expect(page.locator(".partner-corner")).toHaveCount(2);
    if (width === 390) {
      expect(
        await page
          .locator(".partner-corner")
          .first()
          .evaluate((n) => getComputedStyle(n).position),
      ).toBe("static");
      const adBox = await page.locator(".partner-corners").boundingBox(),
        header = await page.locator("#header").boundingBox();
      expect(adBox!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 1);
      expect(adBox!.y).toBeLessThan(header!.y + header!.height + 35);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
    }
    await page
      .getByRole("button", { name: "关闭广告", exact: true })
      .first()
      .click();
    await expect(page.locator(".partner-corner")).toHaveCount(1);
    await page
      .locator('[data-action="home-category"][data-value="公益站"]')
      .click();
    await expect(page.locator("tr.partner-rank-row")).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await page
      .locator('[data-action="home-category"][data-value="全部"]')
      .click();
    await expect(page.locator("tr.partner-rank-row")).toHaveCount(1);
    await page.goto("/stations/categories/enterprise/");
    await expect(page.locator(".partner-corner")).toHaveCount(2);
    await expect(
      page.locator('[data-partner-slot="list_top"] .partner-card'),
    ).toHaveCount(1);
    await page
      .locator(".public-site")
      .evaluate((n) => n.setAttribute("data-theme", "dark"));
    expect(
      await page
        .locator(".partner-card")
        .first()
        .evaluate((n) => getComputedStyle(n).backgroundColor),
    ).toBe("rgb(23, 30, 44)");
    await page.screenshot({
      path: `../verification/advertising-category-${width}.png`,
      fullPage: false,
    });
    await page.goto("/stations/");
    await expect(page.locator(".partner-corner")).toHaveCount(0);
    await expect(
      page.locator('[data-partner-slot="list_top"] .partner-card'),
    ).toHaveCount(1);
    const detailHref = await page
      .locator(".service-ledger .table-name")
      .first()
      .getAttribute("href");
    await page.goto(detailHref!);
    await expect(page.locator(".partner-corner")).toHaveCount(0);
    await expect(
      page.locator('[data-partner-slot="list_top"] .partner-card'),
    ).toHaveCount(0);
    await expect(
      page.locator(".partner-footer .partner-card").first(),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });
}

async function login(page: import("@playwright/test").Page) {
  await page.goto("/admin/login/");
  await page.getByLabel("登录邮箱", { exact: true }).fill("admin@kugni.com");
  await page.getByLabel("登录密码", { exact: true }).fill("AdsPreview!2026");
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await page.waitForURL(/dashboard/);
  await page.goto("/admin/advertising/campaigns/");
  await expect(page.getByRole("button", { name: "＋ 新建广告" })).toBeVisible();
}

test("editor previews unsaved values and actual rank row without analytics or navigation", async ({
  page,
}) => {
  const events: string[] = [],
    errors: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/advertising/events/") || r.url().includes("/go/"))
      events.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  await page.addStyleTag({
    content:
      ".advert-card,.advert-link,.advert-section,.ad-slot {display:none!important}",
  });
  await page.getByRole("button", { name: "＋ 新建广告" }).click();
  const dialog = page.locator("dialog[open]");
  await dialog.getByLabel("广告名称", { exact: false }).fill("未保存预览品牌");
  await dialog
    .getByLabel("简短介绍", { exact: false })
    .fill("介绍跟随输入立即变化");
  await expect(dialog.locator(".partner-copy strong")).toHaveText(
    "未保存预览品牌",
  );
  await expect(dialog.locator(".partner-card")).toBeVisible();
  await dialog
    .locator('input[type="file"]')
    .setInputFiles(
      ".runtime/advertising-preview-storage/uploads/advert-preview-0.png",
    );
  await expect(dialog.locator(".partner-media img")).toBeVisible();
  await page.screenshot({
    path: "verification/advertising-image-preview-fixed.png",
    fullPage: false,
  });
  await dialog.getByRole("combobox", { name: "投放位置", exact: true }).click();
  await page
    .getByRole("option", { name: "全站角标＋列表顶部＋全站页脚", exact: true })
    .click();
  await dialog.getByRole("button", { name: "全站角标", exact: true }).click();
  await dialog.getByRole("button", { name: "手机", exact: true }).click();
  await expect(dialog.locator(".partner-card.partner-mobile")).toBeVisible();
  expect(
    await dialog
      .locator(".partner-link")
      .evaluate((n) => getComputedStyle(n).flexDirection),
  ).toBe("row");
  await dialog
    .getByLabel("图片地址", { exact: true })
    .fill("http://127.0.0.1:3002/uploads/missing-preview-image.png");
  await expect(dialog.getByText("图片加载失败，已显示品牌占位")).toBeVisible();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await dialog.getByRole("button", { name: "放弃修改", exact: true }).click();
  const rank = page
    .locator(".advert-table tbody tr")
    .filter({ hasText: "榜首广告位" });
  await rank.getByRole("button", { name: "预览", exact: true }).click();
  await expect(dialog.locator(".service-ledger tbody tr")).toHaveCount(1);
  await expect(dialog.locator(".testing-cell")).toBeVisible();
  const url = page.url();
  await dialog.locator(".table-name").click();
  await expect(page).toHaveURL(url);
  await page.screenshot({
    path: "../verification/advertising-rank-preview.png",
    fullPage: false,
  });
  expect(events).toEqual([]);
  expect(errors).toEqual([]);
});

for (const width of [1440, 390])
  test(`custom date picker stays inside dialog and viewport ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await login(page);
    await page
      .getByRole("button", { name: "＋ 新建广告", exact: true })
      .click();
    const editor = page.locator("dialog[open]");
    expect(
      await editor
        .locator('select,input[type="date"],input[type="time"]')
        .count(),
    ).toBe(0);
    const date = editor.getByRole("button", {
      name: "到期日期 *",
      exact: true,
    });
    await date.click();
    const calendar = page.locator(".workspace-date-panel:popover-open");
    await expect(calendar).toBeVisible();
    await page.screenshot({
      path: `verification/workspace-calendar-${width}.png`,
      fullPage: false,
    });
    const rect = await calendar.boundingBox();
    expect(rect!.x).toBeGreaterThanOrEqual(0);
    expect(rect!.y).toBeGreaterThanOrEqual(0);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(width + 1);
    expect(rect!.y + rect!.height).toBeLessThanOrEqual(901);
    await calendar.getByRole("button", { name: "下个月", exact: true }).click();
    const choice = calendar.getByRole("gridcell", { name: /^2027-01-15$/ });
    await choice.click();
    await expect(date).toContainText("2027/01/15");
    await date.click();
    await page.keyboard.press("Escape");
    await expect(editor).toBeVisible();
    await expect(calendar).toHaveCount(0);
    await editor
      .getByRole("combobox", { name: "投放状态", exact: true })
      .click();
    await expect(
      page.getByRole("listbox", { name: "投放状态", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(editor).toBeVisible();
    await page.screenshot({
      path: `verification/workspace-controls-${width}.png`,
      fullPage: false,
    });
  });

test("shared task editor uses the same styled time picker", async ({
  page,
}) => {
  await login(page);
  const context = await (
    await page.request.get("/api/v1/admin/context/")
  ).json();
  const module = context.modules.find(
    (m: { key: string }) => m.key === "collection-tasks",
  );
  await page.goto(module.path);
  await page.getByRole("button", { name: /^新增/ }).click();
  const dialog = page.locator(".admin-dialog[open]");
  const trigger = dialog.getByRole("button", {
    name: "每日更新时间",
    exact: true,
  });
  await trigger.click();
  const picker = page.locator(".workspace-date-panel:popover-open");
  await picker.getByRole("option", { name: "06 时", exact: true }).click();
  await picker.getByRole("option", { name: "30 分", exact: true }).click();
  await picker.getByRole("button", { name: "确定", exact: true }).click();
  await expect(trigger).toContainText("06:30");
  await expect(dialog.locator('input[type="time"],select')).toHaveCount(0);
});

test("orders require receipt, preview and explicit apply; statistics query and CSV", async ({
  page,
}) => {
  await login(page);
  await page.getByRole("tab", { name: "订单与收退款" }).click();
  await page.getByRole("button", { name: "＋ 登记订单" }).click();
  const dialog = page.locator("dialog[open]"),
    name = "本地订单验收-" + Date.now();
  await dialog
    .getByLabel("广告主", { exact: false })
    .first()
    .fill("测试广告主");
  await dialog
    .getByLabel("联系方式", { exact: false })
    .fill("test@example.com");
  await dialog.getByLabel("订单金额", { exact: false }).fill("99.50");
  await dialog.getByRole("combobox", { name: "投放位置", exact: true }).click();
  await page.getByRole("option", { name: "全站页脚", exact: true }).click();
  await dialog.getByLabel("广告名称", { exact: false }).fill(name);
  await dialog
    .getByLabel("跳转地址", { exact: false })
    .fill("https://example.com/?invite=local&utm_source=kugni");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  let row = page.locator(".advert-table tbody tr").first();
  await expect(row).toContainText("待付款");
  await row.getByRole("button", { name: "登记收款", exact: true }).click();
  await dialog
    .getByLabel("收款 / 退款凭证编号", { exact: false })
    .fill("LOCAL-PAY-12345");
  await dialog.getByRole("button", { name: "确认登记", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  row = page.locator(".advert-table tbody tr").first();
  await expect(row).toContainText("已支付");
  await expect(row).toContainText("尚未执行");
  await row.getByRole("button", { name: "预览投放安排" }).click();
  await expect(
    dialog.getByRole("button", { name: "确认执行投放" }),
  ).toBeVisible();
  await expect(dialog.locator(".partner-copy strong")).toHaveText(name);
  await dialog.getByRole("button", { name: "确认执行投放" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".advert-table tbody tr").first()).toContainText(
    name,
  );
  const orderResponse = await page.request.get(
    "/api/v1/admin/advertising/orders/",
  );
  const currentOrder = (await orderResponse.json()).items.find(
    (order: { campaignName: string }) => order.campaignName === name,
  );
  await page
    .locator(".advert-table tbody tr")
    .first()
    .getByRole("button", { name: "效果报告", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "截至日期（不含）", exact: true }),
  ).toContainText(currentOrder.end.replaceAll("-", "/"));
  await expect(
    page.getByRole("button", { name: "查询", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "导出 CSV" })).toHaveAttribute(
    "href",
    /export=true/,
  );
  await page.getByRole("combobox", { name: "统计位置", exact: true }).click();
  await page.getByRole("option", { name: "全站页脚", exact: true }).click();
  const response = page.waitForResponse(
    (r) =>
      r.url().includes("/advertising/statistics/") &&
      r.url().includes("position=footer"),
  );
  await page.getByRole("button", { name: "查询", exact: true }).click();
  expect((await response).status()).toBe(200);
});
