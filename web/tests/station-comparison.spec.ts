import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";

const model = "gpt-comparison-fixture";
async function setup(page: Page, request: APIRequestContext, english = false) {
  const { items: stations } = await (
    await request.get("/api/v1/public/stations/?page_size=100")
  ).json();
  const ids = stations.slice(0, 2).map((s: { id: string }) => s.id);
  await page.addInitScript(
    (ids) => localStorage.setItem("kugni.compare", JSON.stringify(ids)),
    ids,
  );
  let fail = false;
  await page.route("**/api/v1/public/station-comparison/**", async (route) => {
    if (fail) {
      await route.fulfill({
        status: 503,
        json: { detail: "fixture unavailable" },
      });
      return;
    }
    const requested =
      new URL(route.request().url()).searchParams.get("model") || model;
    if (requested !== model)
      await new Promise((resolve) => setTimeout(resolve, 450));
    const result = (id: string, i: number) => ({
      id,
      modelListed: true,
      pricingUpdatedAt: "2026-11-27T03:00:00Z",
      quotes: (i === 0 ? ["standard", "premium"] : ["standard"]).map(
        (group) => ({
          group,
          cells: [requested, group, "0.5x", "input/output ratios", "—"],
          pricing: {
            unitVerified: i === 0,
            currency: i === 0 ? "CNY" : "未确认",
            unit: "百万 Token",
            input: i === 0 ? (group === "standard" ? 1 : 4) : null,
            output: i === 0 ? 5 : null,
            cache: i === 0 ? 0 : null,
          },
        }),
      ),
      reports:
        i === 0
          ? {
              中转站检测: {
                id: "compare-relay",
                href: "/tools/api-check/reports/compare-relay/",
                type: "中转站检测",
                model: requested,
                score: requested === model ? 92 : 45,
                date: "2026-11-27T02:00:00Z",
                complete: true,
                protocol: "OpenAI Responses",
                version: "relay-14-v1",
                verdict: "通过",
                metrics: {
                  successRate: 90,
                  successCount: 9,
                  requestCount: 10,
                  ttftMs: 120,
                  tokensPerSecond: 42,
                  averageLatencyMs: 800,
                },
                checks: [
                  { id: "stream", label: "流式响应", status: "pass" },
                  { id: "tools", label: "工具调用", status: "fail" },
                ],
              },
              糖果测试: {
                id: "compare-candy",
                href: "/tools/api-check/reports/compare-candy/",
                type: "糖果测试",
                date: "2026-11-27T02:00:00Z",
                score: 0,
                metrics: { correct: 0, total: 20 },
                version: "candy-v1",
              },
              模型指纹: {
                id: "compare-fingerprint",
                href: "/tools/api-check/reports/compare-fingerprint/",
                type: "模型指纹",
                date: "2026-11-27T02:00:00Z",
                metrics: {},
                fingerprint: {
                  predictionName: "Candidate A",
                  probability: 0.72,
                  bank: { version: "modeltrace-fixture" },
                },
              },
            }
          : {},
      channelSnapshot: {
        collectedAt: "2026-11-27T03:00:00Z",
        sourceUrl: "https://example.com/status",
        stale: false,
      },
      channels:
        i === 0
          ? [
              {
                id: "fixture",
                name: "Stable",
                status: "正常",
                modelIds: [requested],
                history: [
                  { at: "2026-11-27T02:00:00Z", seconds: 3600, status: "正常" },
                ],
              },
            ]
          : [],
      channelCount: i === 0 ? 1 : 0,
      channelStates: i === 0 ? { 正常: 1 } : {},
    });
    await route.fulfill({
      json: {
        model: requested,
        models: [
          { id: model, providers: 2 },
          { id: model + "-thinking", providers: 1 },
        ],
        items: ids.map(result),
      },
    });
  });
  await page.goto((english ? "/en" : "") + "/compare/stations/");
  await expect(page.locator("#wk-compare-model")).toHaveValue(model);
  return {
    ids,
    stations,
    fail: (value: boolean) => {
      fail = value;
    },
  };
}

test("comparison uses report metrics, exact quotes, channel evidence and optional policies", async ({
  page,
  request,
}) => {
  const { stations } = await setup(page, request);
  await expect(page.locator(".cmp-score").first()).toContainText("92");
  await expect(page.locator(".cmp-matrix").first()).toContainText("120");
  await expect(page.locator(".cmp-matrix").first()).toContainText("42");
  await expect(page.locator(".cmp-score").nth(1)).toContainText("0 / 20");
  await expect(page.locator(".cmp-probability")).toHaveText("72%");
  await expect(page.locator(".cmp-channel")).toContainText("Stable");
  await expect(page.locator(".cmp-matrix").first()).not.toContainText(
    /来源平均延迟|掺水率|待检测 \/ 待检测/,
  );
  await expect(page.locator(".cmp-report-link").first()).toHaveAttribute(
    "href",
    "/tools/api-check/reports/compare-relay/",
  );
  const inputRow = page
    .locator(".cmp-matrix")
    .first()
    .locator("tr")
    .filter({ has: page.locator("th", { hasText: /^输入价格$/ }) });
  await expect(inputRow).toContainText("¥1");
  await expect(inputRow).toContainText("未核实金额");
  await page.locator(".cmp-group").first().selectOption("premium");
  await expect(inputRow).toContainText("¥4");
  await expect(page.locator(".cmp-score").first()).toContainText("92");
  await page.locator(".cmp-more summary").first().click();
  await expect(page.locator(".cmp-check.fail")).toHaveText("未通过");
  await expect(page.locator(".cmp-more").last()).not.toHaveAttribute(
    "open",
    "",
  );
  const href = await page
    .locator(".cmp-test-link")
    .first()
    .getAttribute("href");
  const url = new URL(href!, "http://127.0.0.1:3001");
  expect(url.searchParams.get("model")).toBe(model);
  expect(url.searchParams.get("endpoint")).toBe(stations[0].domain);
  await page.locator(".cmp-test-link").first().click();
  await expect(page.locator('[name="endpoint"]')).toHaveValue(
    stations[0].domain,
  );
  await expect(page.locator("#check-model")).toHaveValue(model);
});

test("model switch discards old results and retains differences filter; failures retry", async ({
  page,
  request,
}) => {
  const fixture = await setup(page, request);
  await page.locator("#wk-differences").check();
  await expect(page.locator('tr[data-equal="true"]').first()).toBeHidden();
  await page.locator("#wk-compare-model").fill(model + "-thinking");
  await page.locator("#wk-compare-model").dispatchEvent("change");
  await expect(page.locator(".cmp-message")).toBeVisible();
  await expect(page.locator(".cmp-score")).toHaveCount(0);
  await expect(page.locator(".cmp-score").first()).toContainText("45");
  await expect(page.locator("#wk-differences")).toBeChecked();
  fixture.fail(true);
  await page.locator('[data-action="compare-reload"]').click();
  await expect(page.locator(".cmp-message")).toContainText("加载失败");
  fixture.fail(false);
  await page.locator('[data-action="compare-reload"]').click();
  await expect(page.locator(".cmp-score").first()).toContainText("45");
});

test("comparison stays readable on mobile and in dark mode with English links", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("kugni.theme", "dark"));
  await setup(page, request, true);
  await expect(page.locator(".cmp-controls")).toContainText(
    "Compare the same model",
  );
  await expect(page.locator(".cmp-matrix").first()).toContainText(
    "No public test yet",
  );
  await expect(page.locator(".cmp-report-link").first()).toHaveAttribute(
    "href",
    "/en/tools/api-check/reports/compare-relay/",
  );
  await expect(page.locator(".cmp-test-link").first()).toHaveAttribute(
    "href",
    /^\/en\/tools\/api-check\//,
  );
  expect(await page.locator(".wk-compare").innerText()).not.toMatch(
    /[\u3400-\u9fff]/u,
  );
  const widths = await page.evaluate(() => ({
    viewport: innerWidth,
    body: document.documentElement.scrollWidth,
    scroller: document.querySelector(".wk-matrix-scroll")!.scrollWidth,
    visible: document.querySelector(".wk-matrix-scroll")!.clientWidth,
  }));
  expect(widths.body).toBeLessThanOrEqual(widths.viewport + 1);
  expect(widths.scroller).toBeGreaterThan(widths.visible);
  await page.screenshot({
    path: "../verification/comparison-mobile-dark-en.png",
    fullPage: true,
  });
});

test("live comparison distinguishes missing public tests and keeps four-station picker", async ({
  page,
  request,
}) => {
  const { items } = await (
    await request.get("/api/v1/public/stations/?page_size=100")
  ).json();
  await page.addInitScript(
    (ids) => localStorage.setItem("kugni.compare", JSON.stringify(ids)),
    items.slice(0, 2).map((s: { id: string }) => s.id),
  );
  await page.goto("/compare/stations/");
  await expect(page.locator("#wk-compare-model")).toBeVisible();
  await expect(page.locator(".cmp-context").first()).toContainText(
    "最新审核公开报告",
  );
  await expect(page.locator(".cmp-matrix").first()).toContainText(
    "暂无公开实测",
  );
  await page.screenshot({
    path: "../verification/comparison-desktop-live.png",
    fullPage: true,
  });
  await page.locator('[data-action="work-choose-sites"]').first().click();
  await page.locator('.wk-picker-option[aria-pressed="false"]').first().click();
  await page.locator('.wk-picker-option[aria-pressed="false"]').first().click();
  await expect(
    page.locator('.wk-picker-option[aria-pressed="false"]').first(),
  ).toBeDisabled();
  await page.getByRole("button", { name: "完成选择" }).click();
  await expect(
    page.locator(".cmp-matrix").first().locator("thead th"),
  ).toHaveCount(5);
});
