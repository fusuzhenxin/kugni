import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const password = readFileSync("../api/.env", "utf8")
  .match(/^BOOTSTRAP_PASSWORD=(.+)$/m)![1]
  .trim();
const candy = JSON.parse(
  readFileSync("../shared/candy-questions.json", "utf8"),
);
const bank = JSON.parse(readFileSync("../shared/modeltrace-bank.json", "utf8"));
const golden = JSON.parse(
  readFileSync("../api/tests/fixtures/modeltrace-parity.json", "utf8"),
).cases[1];
const checkNames = [
  "协议识别",
  "响应结构",
  "模型回显",
  "模型一致性",
  "流式响应",
  "输出控制",
  "上下文记忆",
  "系统指令",
  "工具调用",
  "多模态",
  "推理参数",
  "用量审计",
  "缓存与重放",
  "长上下文真实性",
];
const basic = {
  id: "parity-basic",
  model: "gpt-6-test-fixture",
  type: "中转站检测",
  status: "待审核",
  score: 92,
  date: "2026-11-26T12:00:00Z",
  evidence: {
    version: "veridrop-basic-14-v1",
    success: true,
    protocol: "OpenAI Chat Completions",
    verdict: "通过",
    counted: 14,
    requestCount: 12,
    elapsedMs: 7000,
    averageLatencyMs: 540,
    ttftMs: 130,
    tokensPerSecond: 42,
    checks: checkNames.map((label, index) => ({
      id: "check-" + index,
      label,
      status: index === 5 ? "warn" : "pass",
      summary: "本地浏览器表现层夹具，实际协议由Python模拟接口验证。",
      sampleIndices: [0],
    })),
    samples: [
      {
        text: "fixture-evidence",
        elapsedMs: 540,
        usage: { prompt_tokens: 40, completion_tokens: 4 },
      },
    ],
  },
};
const fingerprint = {
  id: "parity-fingerprint",
  model: "not-in-bank-fixture",
  type: "模型指纹",
  status: "待审核",
  score: null,
  date: "2026-11-26T12:00:00Z",
  evidence: {
    version: "modeltrace-global-v1",
    success: true,
    complete: true,
    manual: false,
    conclusion:
      "浏览器表现层夹具，概率来自原版JavaScript算法对人工整数样本的计算。",
    fingerprint: {
      prediction: golden.prediction,
      predictionName: golden.prediction,
      probability: golden.probabilities[golden.prediction],
      usedOutputs: 3,
      family: golden.family,
      familyProbability: 0.98,
      bank: { models: 19, builtAt: bank.built_at },
      candidates: Object.entries(golden.probabilities)
        .map(([model, probability]) => ({
          model,
          name: model,
          probability,
          family: bank.models.find((row: { id: string }) => row.id === model)
            .family_name,
        }))
        .sort((left: any, right: any) => right.probability - left.probability),
    },
    samples: golden.outputs.map(
      (row: { text: string; expected_count: number }) => ({
        numbers: row.text.split(",").map(Number),
        count: row.expected_count,
        expectedCount: row.expected_count,
        accepted: true,
      }),
    ),
  },
};
const candyReport = {
  id: "parity-candy",
  model: "candy-browser-fixture",
  type: "糖果测试",
  status: "待审核",
  date: "2026-11-26T12:00:00Z",
  score: 80,
  evidence: {
    success: true,
    complete: true,
    total: 5,
    answered: 5,
    correct: 4,
    samples: candy.questions.slice(0, 5).map((q: any[], index: number) => ({
      category: candy.categories[q[0]],
      prompt: q[1],
      options: q[2],
      expected: String.fromCharCode(65 + q[3]),
      pickedKey: String.fromCharCode(65 + (index < 4 ? q[3] : (q[3] + 1) % 4)),
      answer:
        "分析过程……\n答案：" +
        String.fromCharCode(65 + (index < 4 ? q[3] : (q[3] + 1) % 4)),
      correct: index < 4,
      missed: false,
    })),
  },
};

async function login(page: Page) {
  await page.goto("/admin/login/");
  await page.getByLabel("登录邮箱", { exact: true }).fill("admin@kugni.com");
  await page.getByLabel("登录密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "进入工作台", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard\//);
}

async function reports(page: Page) {
  for (const record of [basic, fingerprint, candyReport]) {
    await page.route("**/api/v1/tests/reports/" + record.id + "/", (route) =>
      route.fulfill({ json: record }),
    );
    await page.route(
      "**/api/v1/tests/reports/" + record.id + "/share/",
      (route) =>
        route.fulfill({
          json: {
            url:
              "/tools/api-check/reports/" +
              record.id +
              "/?token=browser-fixture",
          },
        }),
    );
  }
}

test("default form sends the full suite, shows fourteen live checks and renders the real report contract", async ({
  page,
}) => {
  await login(page);
  await reports(page);
  let releaseFavorites!: () => void;
  const delayedFavorites = new Promise<void>((resolve) => {
    releaseFavorites = resolve;
  });
  await page.route("**/api/v1/member/favorites/", async (route) => {
    await delayedFavorites;
    await route.continue();
  });
  let submitted: any,
    done = false;
  const runStarted = new Date(Date.now() - 2000).toISOString();
  await page.route("**/api/v1/tests/executions/", (route) =>
    route.request().method() === "POST"
      ? ((submitted = route.request().postDataJSON()),
        route.fulfill({
          status: 202,
          json: { id: "parity-job", status: "queued" },
        }))
      : route.continue(),
  );
  await page.route("**/api/v1/tests/executions/parity-job/", (route) =>
    route.fulfill({
      json: {
        id: "parity-job",
        model: "gpt-6-test-fixture",
        type: "中转站检测",
        protocol: "OpenAI Chat Completions",
        createdAt: runStarted,
        startedAt: runStarted,
        name: "完整检测",
        status: done ? "completed" : "running",
        total: 1,
        completed: done ? 1 : 0,
        progress: {
          kind: "中转站检测",
          total: 14,
          completed: 5,
          checks: basic.evidence.checks.map((row, index) => ({
            ...row,
            status: index < 5 ? "pass" : index === 5 ? "running" : "pending",
          })),
        },
        reports: done ? [basic] : [],
      },
    }),
  );
  await page.goto("/tools/api-check/");
  await expect(page.locator('[name="testType"]')).toHaveValue("中转站检测");
  await page.locator('[name="endpoint"]').fill("https://example.com/v1");
  await page.locator("#api-key").fill("browser-fixture-secret");
  await page.locator("#check-model").fill("gpt-6-test-fixture");
  await page.locator('[name="testType"]').selectOption("流式性能");
  releaseFavorites();
  await page.waitForResponse((response) =>
    response.url().endsWith("/api/v1/member/favorites/"),
  );
  await expect(page.locator("#api-key")).toHaveValue("browser-fixture-secret");
  await expect(page.locator("#check-model")).toHaveValue("gpt-6-test-fixture");
  await page.locator('[name="testType"]').selectOption("中转站检测");
  await page.evaluate(() => ((window as any).__testNavigation = "fixture"));
  await page.locator("#check-form button[type=submit]").click();
  await expect.poll(() => submitted?.type).toBe("中转站检测");
  expect(submitted.protocol).toBe("auto");
  await expect(page).toHaveURL(/\/tools\/api-check\/executions\/parity-job\//);
  await expect(
    page.getByRole("heading", { name: "中转站检测结果", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".probe-progress-checks li")).toHaveCount(14);
  await expect(page.locator("#check-form")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__testNavigation)).toBe(
    "fixture",
  );
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(page.url()).not.toContain("browser-fixture-secret");
  await page.reload();
  await expect(page.locator(".probe-progress-checks li")).toHaveCount(14);
  await page.screenshot({
    path: "../verification/detection-progress-fixture.png",
    fullPage: true,
  });
  done = true;
  await expect(page).toHaveURL(/parity-basic/);
  await expect(page.locator(".cr-item")).toHaveCount(14);
  await expect(page.locator(".cr-summary")).toContainText(
    "完整中转站检测 · 14项",
  );
  await expect(page.locator(".cr-score svg")).toBeVisible();
  await expect(page.locator(".cr-stats > div")).toHaveCount(5);
  await page.locator(".cr-item").nth(8).locator("summary").click();
  await expect(page.locator(".cr-item").nth(8)).toContainText(
    "fixture-evidence",
  );
  await page.goBack();
  await expect(page).toHaveURL(/\/tools\/api-check\/$/);
  await expect(page.locator("#check-form")).toBeVisible();
});

test("ModelTrace manual prompts renew and submit matching expected counts", async ({
  page,
}) => {
  await login(page);
  await reports(page);
  await page.goto("/tools/candy-test/");
  await page
    .locator("label")
    .filter({ has: page.locator('[name="count"][value="5"]') })
    .click();
  await expect(page.locator("[data-candy-category] div span")).toHaveText([
    "2 题",
    "1 题",
    "2 题",
    "0 题",
  ]);
  let submitted: any;
  await page.route("**/api/v1/tests/fingerprint-samples/", (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { id: fingerprint.id } });
  });
  await page.goto("/tools/model-fingerprint/");
  await page.getByRole("tab", { name: "手动粘贴回答", exact: true }).click();
  const first = await page
    .locator('[data-fingerprint-prompt="0"]')
    .textContent();
  await expect(page.locator('[data-fingerprint-prompt="0"]')).toContainText(
    "1 到 355",
  );
  await page.getByRole("button", { name: "换一组题目", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "手动粘贴回答", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  expect(
    await page.locator('[data-fingerprint-prompt="0"]').textContent(),
  ).not.toBe(first);
  const lengths = await page
    .locator("[data-fingerprint-prompt]")
    .evaluateAll((nodes) =>
      nodes.map((node) => Number((node as HTMLElement).dataset.expectedCount)),
    );
  await page.locator('[name="answer0"]').fill(golden.outputs[0].text);
  await page.locator("#model-test-manual-form button[type=submit]").click();
  await expect.poll(() => submitted?.expectedCounts).toEqual(lengths);
  await expect(page).toHaveURL(/parity-fingerprint/);
  await expect(page.locator(".fingerprint-result-hero")).toContainText(
    golden.prediction,
  );
  await expect(page.locator(".report-candidates")).toContainText(
    "19 个库内候选",
  );
  await page.locator(".report-more-candidates summary").click();
  await expect(page.locator(".report-candidates tbody tr")).toHaveCount(19);
});

test("three report layouts, evidence, posters and mobile dark mode stay readable", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await login(page);
  await reports(page);
  for (const record of [basic, candyReport, fingerprint]) {
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 960 });
      await page.goto("/tools/api-check/reports/" + record.id + "/");
      await page
        .locator(".public-site")
        .evaluate(
          (node, dark) =>
            node.setAttribute("data-theme", dark ? "dark" : "light"),
          width === 390,
        );
      await expect(page.locator("h1")).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width + 1);
      await page.screenshot({
        path: `../verification/${record.id}-${width}-fixture.png`,
        fullPage: true,
        animations: "disabled",
      });
      if (record === basic) {
        await page
          .getByRole("tab", { name: "原始服务器响应", exact: true })
          .click();
        await expect(page.locator(".cr-response-table tbody tr")).toHaveCount(
          14,
        );
        await expect(
          page.getByRole("button", { name: "复制 JSON", exact: true }),
        ).toBeVisible();
        const more = page.locator("[data-report-expand]").first();
        await more.click();
        await expect(more).toHaveAttribute("aria-expanded", "true");
        await expect(
          page.locator(".cr-response-fold.is-open pre"),
        ).toContainText("fixture-evidence");
        await more.click();
        await expect(more).toHaveAttribute("aria-expanded", "false");
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width + 1);
        await page.screenshot({
          path: `../verification/relay-response-table-${width}-fixture.png`,
          fullPage: true,
          animations: "disabled",
        });
        await page.locator("[data-report-check]").first().click();
        await expect(
          page.getByRole("tab", { name: "检测报告", exact: true }),
        ).toHaveAttribute("aria-selected", "true");
        await expect(page.locator("#cr-check-0")).toHaveAttribute("open", "");
      }
    }
    await page
      .getByRole("button", { name: "分享海报", exact: true })
      .first()
      .click();
    await expect(page.locator(".report-share-canvas")).toHaveAttribute(
      "data-ready",
      "true",
    );
    const png = await page
      .locator(".report-share-canvas")
      .evaluate((node: HTMLCanvasElement) => node.toDataURL());
    require("node:fs").writeFileSync(
      `../verification/${record.id}-poster-fixture.png`,
      Buffer.from(png.split(",")[1], "base64"),
    );
    await page
      .getByRole("button", { name: "关闭分享弹窗", exact: true })
      .click();
  }
  expect(errors).toEqual([]);
});

for (const scenario of [
  {
    path: "/tools/candy-test/",
    type: "糖果测试",
    title: "糖果测试结果",
    report: candyReport,
  },
  {
    path: "/tools/model-fingerprint/",
    type: "模型指纹",
    title: "模型指纹结果",
    report: fingerprint,
  },
]) {
  test(
    scenario.type +
      " opens a dedicated result immediately and resumes after refresh",
    async ({ page }) => {
      await login(page);
      await reports(page);
      let submitted: any,
        done = false,
        calls = 0;
      await page.route("**/api/v1/tests/executions/", (route) =>
        route.request().method() === "POST"
          ? ((submitted = route.request().postDataJSON()),
            calls++,
            route.fulfill({
              status: 202,
              json: { id: "tool-run-fixture", status: "queued" },
            }))
          : route.continue(),
      );
      await page.route(
        "**/api/v1/tests/executions/tool-run-fixture/",
        (route) =>
          route.fulfill({
            json: {
              id: "tool-run-fixture",
              name: "模型检测",
              model: "browser-fixture-model",
              type: scenario.type,
              protocol: "OpenAI Chat Completions",
              createdAt: new Date().toISOString(),
              startedAt: new Date().toISOString(),
              status: done ? "completed" : "running",
              completed: done ? 1 : 0,
              total: 1,
              progress: {
                kind: scenario.type,
                completed: 1,
                total: scenario.type === "糖果测试" ? 5 : 3,
                current: 2,
                correct: 1,
                ...(scenario.type === "糖果测试"
                  ? {
                      question: {
                        title: "浏览器题目夹具",
                        prompt: "用于验证当前题目区域",
                        options: ["甲", "乙", "丙", "丁"],
                      },
                    }
                  : {}),
              },
              reports: done ? [scenario.report] : [],
            },
          }),
      );
      await page.goto(scenario.path);
      await expect(page.locator('[name="protocol"]')).toHaveCount(0);
      await page.locator('[name="endpoint"]').fill("https://example.com/v1");
      await page.locator("#tool-api-key").fill("tool-run-browser-secret");
      await page.locator("#tool-model").fill("browser-fixture-model");
      if (scenario.type === "糖果测试")
        await page.locator('label:has(input[name="count"][value="5"])').click();
      await page.locator("#model-test-form button[type=submit]").click();
      await expect(page).toHaveURL(/\/executions\/tool-run-fixture\//);
      await expect(
        page.getByRole("heading", { name: scenario.title, exact: true }),
      ).toBeVisible();
      expect(submitted.type).toBe(scenario.type);
      expect(submitted.protocol).toBe("auto");
      if (scenario.type === "糖果测试") {
        expect(submitted.questionCount).toBe(5);
        await expect(page.locator(".probe-current-question")).toContainText(
          "浏览器题目夹具",
        );
      } else
        await expect(page.locator(".probe-progress-checks li")).toHaveCount(3);
      await expect(page.locator("#model-test-form")).toHaveCount(0);
      await page.reload();
      await expect(
        page.getByRole("heading", { name: scenario.title, exact: true }),
      ).toBeVisible();
      expect(calls).toBe(1);
      expect(page.url()).not.toContain("tool-run-browser-secret");
      await page.setViewportSize({ width: 390, height: 844 });
      await page
        .locator(".public-site")
        .evaluate((node) => node.setAttribute("data-theme", "dark"));
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(391);
      await page.screenshot({
        path:
          "../verification/execution-" +
          (scenario.type === "糖果测试" ? "candy" : "fingerprint") +
          "-mobile-fixture.png",
        fullPage: true,
      });
      done = true;
      await expect(page).toHaveURL(
        new RegExp("/reports/" + scenario.report.id + "/"),
      );
      await expect(page.locator(".execution-result")).toHaveCount(0);
      await expect(page.locator("h1")).toBeVisible();
    },
  );
}

test("history opens reports or live results directly and old execution links redirect without a dialog", async ({
  page,
}) => {
  await login(page);
  await reports(page);
  await page.route("**/api/v1/tests/executions/", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: "history-running",
            name: "gpt-fixture · 中转站检测",
            status: "running",
            created: "2026-11-26T12:00:00Z",
            reports: [],
          },
          {
            id: "history-completed",
            name: "gpt-fixture · 中转站检测",
            status: "completed",
            created: "2026-11-26T11:00:00Z",
            reports: [basic],
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/tests/executions/history-running/", (route) =>
    route.fulfill({
      json: {
        id: "history-running",
        type: "中转站检测",
        model: "history-model",
        status: "running",
        progress: { total: 14, completed: 2 },
        reports: [],
      },
    }),
  );
  await page.goto("/tools/history/");
  await expect(page.locator(".wk-history-row")).toHaveCount(2);
  const running = page.locator(".wk-history-row").first();
  await expect(running.getByRole("link", { name: /查看进度/ })).toHaveAttribute(
    "href",
    "/tools/api-check/executions/history-running/",
  );
  await expect(
    page
      .locator(".wk-history-row")
      .nth(1)
      .getByRole("link", { name: /查看报告/ }),
  ).toHaveAttribute("href", "/tools/api-check/reports/parity-basic/");
  await page
    .locator(".wk-history-row")
    .nth(1)
    .getByRole("link", { name: /查看报告/ })
    .click();
  await expect(page.locator(".cr-item")).toHaveCount(14);
  await page.goto("/tools/history/?execution=history-running");
  await expect(page).toHaveURL(/\/executions\/history-running\//);
  await expect(page.locator(".probe-progress-checks li")).toHaveCount(14);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("stopping a run waits for partial evidence and a queued cancellation stays on its result", async ({
  page,
}) => {
  await login(page);
  await reports(page);
  let stopped = false,
    saved = false;
  await page.route("**/api/v1/tests/executions/cancel-run/", (route) =>
    route.fulfill({
      json: {
        id: "cancel-run",
        type: "中转站检测",
        model: "cancel-fixture",
        protocol: "OpenAI Responses",
        status: stopped ? "cancelled" : "running",
        finishedAt: saved ? new Date().toISOString() : null,
        progress: { total: 14, completed: 5 },
        reports: saved ? [basic] : [],
      },
    }),
  );
  await page.route("**/api/v1/tests/executions/cancel-run/cancel/", (route) => {
    stopped = true;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto("/tools/api-check/executions/cancel-run/");
  await page.getByRole("button", { name: "停止检测", exact: true }).click();
  await expect(page.locator(".cr-identity")).toContainText(
    "正在保存已取得的结果",
  );
  await expect(
    page.getByRole("button", { name: "停止检测", exact: true }),
  ).toHaveCount(0);
  saved = true;
  await expect(page).toHaveURL(/\/reports\/parity-basic\//);
  await page.route("**/api/v1/tests/executions/queued-stop/", (route) =>
    route.fulfill({
      json: {
        id: "queued-stop",
        type: "糖果测试",
        questionCount: 15,
        status: "cancelled",
        finishedAt: new Date().toISOString(),
        progress: {},
        reports: [],
      },
    }),
  );
  await page.goto("/tools/api-check/executions/queued-stop/");
  await expect(page.locator(".cr-identity")).toContainText("已停止");
  await expect(page.locator(".cr-meta")).toContainText("0 / 15");
  await expect(page.getByRole("link", { name: /重新检测/ })).toHaveAttribute(
    "href",
    "/tools/candy-test/",
  );
});

test("English execution URLs keep language and noindex; read errors can retry", async ({
  page,
}) => {
  await login(page);
  await reports(page);
  let readable = false,
    done = false;
  await page.route("**/api/v1/tests/executions/english-run/", (route) =>
    readable
      ? route.fulfill({
          json: {
            id: "english-run",
            type: "中转站检测",
            model: "english-fixture",
            status: done ? "completed" : "running",
            progress: { total: 14, completed: 0 },
            reports: done ? [basic] : [],
          },
        })
      : route.fulfill({ status: 404, json: { detail: "任务不存在" } }),
  );
  const response = await page.goto(
    "/en/tools/api-check/executions/english-run/",
  );
  expect(await response!.text()).toMatch(
    /name="robots" content="noindex, nofollow"/,
  );
  await expect(
    page.getByRole("button", { name: "Reload", exact: true }),
  ).toBeVisible();
  readable = true;
  await page.getByRole("button", { name: "Reload", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "API relay test result", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator(".execution-result .cr-top")
      .getByRole("link", { name: /Test history/ }),
  ).toHaveAttribute("href", "/en/tools/history/");
  done = true;
  await expect(page).toHaveURL(
    /\/en\/tools\/api-check\/reports\/parity-basic\//,
  );
});

test("a direct execution URL asks guests to sign in with the correct return path", async ({
  page,
}) => {
  await page.goto("/tools/api-check/executions/private-fixture/");
  await expect(
    page.getByRole("heading", { name: "登录后查看检测结果", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".execution-access a")).toHaveAttribute(
    "href",
    "/auth/login/?next=%2Ftools%2Fapi-check%2Fexecutions%2Fprivate-fixture%2F",
  );
});

test("model discovery uses automatic selection and preserves the chosen model", async ({
  page,
}) => {
  await login(page);
  let submitted: any;
  await page.route("**/api/v1/tests/discover/", (route) => {
    submitted = route.request().postDataJSON();
    return route.fulfill({
      json: {
        models: [
          { id: "gpt-6.2-astra" },
          { id: "claude-opus-5-5" },
          { id: "gemini-3-pro" },
        ],
        errors: [],
      },
    });
  });
  await page.goto("/tools/model-fingerprint/");
  await expect(page.locator('[name="protocol"]')).toHaveCount(0);
  await page.locator('[name="endpoint"]').fill("https://example.com/v1");
  await page.locator("#tool-api-key").fill("discovery-browser-fixture");
  await page.locator("#tool-model").fill("claude-opus-5-5");
  await page.locator('[data-tool-action="models"]').click();
  await expect.poll(() => submitted?.protocol).toBe("auto");
  expect(submitted.model).toBe("claude-opus-5-5");
  await expect(page.locator("#tool-model")).toHaveValue("claude-opus-5-5");
  await page.screenshot({
    path: "../verification/auto-protocol-form-desktop-fixture.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .locator(".public-site")
    .evaluate((node) => node.setAttribute("data-theme", "dark"));
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(391);
  await page.screenshot({
    path: "../verification/auto-protocol-form-mobile-fixture.png",
    fullPage: true,
  });
  for (const path of ["/tools/api-check/", "/tools/candy-test/"]) {
    await page.goto(path);
    await expect(page.locator('[name="protocol"]')).toHaveCount(0);
  }
});
