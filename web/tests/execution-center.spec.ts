import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const catalog = JSON.parse(readFileSync("../shared/catalog.json", "utf8"));
const station = {
  id: "fixture-station",
  name: "演示中转站",
  url: "https://provider.example/",
};
const evidence = {
  success: true,
  requestCount: 12,
  elapsedMs: 14000,
  protocol: "OpenAI Responses",
  checks: [
    {
      id: "protocol",
      label: "协议识别",
      status: "pass",
      summary: "响应符合 Responses 协议。",
      sampleIndices: [0],
    },
  ],
  samples: [{ text: "isolated-browser-evidence", elapsedMs: 500 }],
};
const record = {
  id: "center-report",
  model: "same-model",
  type: "中转站检测",
  score: 82,
  status: "待审核",
  date: "2026-11-27T01:00:00Z",
  evidence,
  station,
};

async function adminFixtures(page: Page, running = false, readonly = false) {
  let detailReads = 0,
    reviewed = false;
  const modules = catalog.modules
    .filter((m: any) => ["plans", "executions", "reports"].includes(m.key))
    .map((m: any) => ({ ...m, actions: readonly ? ["view"] : m.actions }));
  const user = {
    id: "browser-admin",
    name: "测试管理员",
    surface: "platform",
    profile: {},
    permissions: [],
    roleName: "管理员",
  };
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    if (path === "/api/v1/auth/session/")
      return route.fulfill({ json: { user, csrf: "isolated-browser-csrf" } });
    if (path === "/api/v1/admin/context/")
      return route.fulfill({
        json: {
          user,
          modules,
          actions: catalog.actions,
          choices: {},
          permissions: [],
        },
      });
    if (path === "/api/v1/admin/records/plans/")
      return route.fulfill({
        json: {
          items: [
            { id: "plan-a", name: "多 Key 计划 A", status: "启用" },
            { id: "plan-b", name: "其他计划 B", status: "启用" },
          ],
          total: 2,
          page: 1,
          pageSize: 15,
        },
      });
    const job = {
      id: "run-a",
      name: "多 Key 计划 A",
      status: running && detailReads === 0 ? "running" : "completed",
      completed: running && detailReads === 0 ? 0 : 2,
      total: 2,
      updated: "2026-11-27T01:00:00",
      startedAt: "2026-11-27T01:00:00",
      finishedAt: "2026-11-27T01:00:15",
      progress: "2 / 2",
      planId: "plan-a",
      station: "演示中转站",
      settings: { publishPolicy: "审核后公开" },
      liveProgress: running
        ? { completed: 0, total: 1, model: "same-model", stream: { phase: "receiving", receivedChars: 1234, timeoutSeconds: 3600 } }
        : undefined,
      trigger: "手动触发",
      operator: "测试管理员",
      targets: ["A", "B"].map((keyName) => ({
        model: "same-model",
        stationName: "演示中转站",
        keyName: "Key " + keyName,
        protocol: "OpenAI Responses",
        items: ["中转站检测"],
      })),
      reportsAvailable: true,
      reports: ["A", "B"].map((keyName, i) => ({
        ...record,
        id: "report-" + i,
        name: "same-model",
        modelId: "same-model",
        routing: { keyName: "Key " + keyName },
        status: reviewed && i === 0 ? "已通过" : "待审核",
        visibility: reviewed && i === 0 ? "公开可见" : "内部可见",
      })),
    };
    if (path === "/api/v1/admin/records/executions/") {
      const items = url.searchParams.get("plan_id") === "plan-b" ? [] : [job];
      return route.fulfill({
        json: { items, total: items.length, page: 1, pageSize: 15 },
      });
    }
    if (path === "/api/v1/admin/records/executions/run-a/") {
      detailReads++;
      return route.fulfill({
        json: {
          ...job,
          ...(running && detailReads === 1 ? { reports: [] } : {}),
        },
      });
    }
    if (path === "/api/v1/admin/records/reports/report-0/actions/approve/") {
      reviewed = true;
      return route.fulfill({ json: { ok: true } });
    }
    if (route.request().method() === "POST")
      throw new Error("Unexpected write: " + path);
    return route.continue();
  });
}

test("plan history persists in URL and execution drawer shows exact Key results and review", async ({
  page,
}) => {
  await adminFixtures(page);
  await page.goto("/admin/tests/plans/");
  await page.locator(".plan-history-action").first().click();
  await expect(page).toHaveURL(/plan_id=plan-a/);
  await expect(page.locator(".testing-filter-banner")).toContainText(
    "多 Key 计划 A",
  );
  await page.reload();
  await page.locator(".row-name").first().click();
  const drawer = page.locator("dialog.execution-drawer[open]");
  await expect(
    drawer.getByRole("heading", { name: /本次模型与 Key 匹配/ }),
  ).toBeVisible();
  await expect(drawer.locator(".execution-result-meta").first()).toContainText(
    "Key A",
  );
  await expect(drawer.locator(".execution-metrics")).toContainText("24");
  await expect(drawer.locator(".execution-result-card").first()).toContainText(
    "协议识别",
  );
  await drawer.locator(".execution-samples > summary").first().click();
  await expect(
    drawer.getByText("isolated-browser-evidence", { exact: true }).first(),
  ).toBeVisible();
  await drawer
    .getByRole("button", { name: "审核通过", exact: true })
    .first()
    .click();
  await drawer.getByRole("button", { name: "确认审核", exact: true }).click();
  await expect(drawer.locator(".execution-result-meta").first()).toContainText(
    "已通过",
  );
  await drawer.locator(".admin-dialog-body").evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.screenshot({
    path: "../verification/execution-center-desktop.png",
    fullPage: true,
  });
  await drawer.getByRole("button", { name: "关闭弹窗" }).click();
  await page.goto(
    "/admin/tests/executions/?plan_id=plan-b&plan_name=其他计划B",
  );
  await expect(page.getByText("暂无记录", { exact: true })).toBeVisible();
});

test("execution drawer refreshes live results and respects read-only actions on mobile", async ({
  page,
}) => {
  await adminFixtures(page, true, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/tests/executions/");
  await page.locator(".row-name").first().click();
  const drawer = page.locator("dialog.execution-drawer[open]");
  await expect(
    drawer.getByText("任务完成首个项目后，结果会自动出现在这里。"),
  ).toBeVisible();
  await expect(drawer.locator(".execution-result-card")).toHaveCount(2);
  await expect(
    drawer.getByRole("button", { name: "审核通过", exact: true }),
  ).toHaveCount(0);
  const box = await drawer.boundingBox();
  expect(box!.x).toBeCloseTo(0, 0);
  expect(box!.height).toBeCloseTo(844, 0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(391);
  expect(
    await drawer
      .locator(".execution-detail")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: "../verification/execution-center-mobile.png",
    fullPage: true,
  });
});

for (const type of ["中转站检测", "糖果测试", "模型指纹"]) {
  test(`${type} report includes safe provider link and filled actions`, async ({
    page,
  }) => {
    await page.route("**/api/v1/tests/reports/center-report/", (route) =>
      route.fulfill({ json: { ...record, type } }),
    );
    await page.goto("/tools/api-check/reports/center-report/");
    const provider = page
      .getByRole("link", { name: "前往中转站 ↗", exact: true })
      .first();
    await expect(provider).toHaveAttribute("href", station.url);
    await expect(provider).toHaveAttribute("target", "_blank");
    const colors = await provider.evaluate((el) => ({
      background: getComputedStyle(el).backgroundColor,
      text: getComputedStyle(el).color,
    }));
    expect(colors.text).toBe("rgb(255, 255, 255)");
    expect(colors.background).not.toBe("rgba(0, 0, 0, 0)");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(provider).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(391);
    if (type === "中转站检测") {
      await page.screenshot({
        path: "../verification/report-actions-mobile.png",
        fullPage: true,
      });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.screenshot({
        path: "../verification/report-actions-desktop.png",
        fullPage: true,
      });
    }
  });
}

test("unassociated report has no guessed provider link", async ({ page }) => {
  await page.route("**/api/v1/tests/reports/center-report/", (route) =>
    route.fulfill({ json: { ...record, station: null } }),
  );
  await page.goto("/tools/api-check/reports/center-report/");
  await expect(page.locator(".relay-suite-report")).toBeVisible();
  await expect(page.locator(".report-station-action")).toHaveCount(0);
});

test("English dark report keeps readable fills and the external provider URL", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("kugni.theme", "dark"));
  await page.route("**/api/v1/tests/reports/center-report/", (route) =>
    route.fulfill({ json: record }),
  );
  await page.goto("/en/tools/api-check/reports/center-report/");
  await expect(page.locator(".public-site")).toHaveAttribute(
    "data-theme",
    "dark",
  );
  const provider = page.getByRole("link", {
    name: "Visit provider ↗",
    exact: true,
  });
  await expect(provider).toHaveAttribute("href", station.url);
  await expect(provider).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    "content",
    /noindex/,
  );
  await page.screenshot({
    path: "../verification/report-actions-english-dark.png",
    fullPage: true,
  });
});

test("live execution center reads existing records without starting a test", async ({
  page,
}) => {
  const password = readFileSync("../api/.env", "utf8")
    .match(/^BOOTSTRAP_PASSWORD=(.+)$/m)![1]
    .trim();
  const login = await page.request.post("/api/v1/auth/login/", {
    data: { email: "admin@kugni.com", password },
  });
  expect(login.status()).toBe(200);
  const list = await page.request.get(
    "/api/v1/admin/records/executions/?page_size=1",
  );
  expect(list.status()).toBe(200);
  const result = await list.json();
  await page.goto("/admin/tests/executions/");
  if (!result.total) {
    await expect(page.getByText("暂无记录", { exact: true })).toBeVisible();
    return;
  }
  const detail = await page.request.get(
    `/api/v1/admin/records/executions/${result.items[0].id}/`,
  );
  expect(detail.status()).toBe(200);
  const execution = await detail.json();
  expect(execution.settings).not.toHaveProperty("ephemeralSecret");
  expect(
    execution.targets.every((t: any) => typeof t.keyName === "string"),
  ).toBe(true);
  await page.locator(".row-name").first().click();
  await expect(page.locator("dialog.execution-drawer[open]")).toBeVisible();
  await expect(page.locator("dialog .execution-result-card")).toHaveCount(
    execution.reports.length,
  );
});
