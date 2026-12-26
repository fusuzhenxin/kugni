import { expect, test, type Page } from "@playwright/test";

const id = "clipboard-fixture";
const reportPath = "/tools/api-check/reports/" + id + "/";
const sharedPath = reportPath + "?token=clipboard-token&source=report";
const report = {
  id,
  model: "gpt-6.2-astra",
  type: "模型指纹",
  score: null,
  status: "待审核",
  visibility: "内部可见",
  date: "2026-12-03T09:00:00Z",
  evidence: {
    success: true,
    complete: true,
    fingerprint: {
      state: "complete",
      usedOutputs: 3,
      prediction: "gpt-5.4",
      predictionName: "gpt-5.4",
      probability: 0.68,
      family: "GPT",
      familyProbability: 0.99,
      bank: { models: 1, builtAt: "2026-11-03" },
      conclusion: "测试夹具，仅验证复制与海报交互。",
      candidates: [
        { model: "gpt-5.4", name: "gpt-5.4", family: "GPT", probability: 0.68 },
      ],
    },
    samples: [],
  },
};

async function setup(
  page: Page,
  mode: "missing" | "denied" | "modern",
  legacyWorks: boolean,
) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(
    ({ mode, legacyWorks }) => {
      const state = { modern: [] as string[], legacy: [] as string[] };
      (window as any).__clipboardChecks = state;
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value:
          mode === "missing"
            ? undefined
            : {
                writeText: async (text: string) => {
                  state.modern.push(text);
                  if (mode === "denied")
                    throw new DOMException(
                      "Clipboard blocked",
                      "NotAllowedError",
                    );
                },
              },
      });
      Object.defineProperty(document, "execCommand", {
        configurable: true,
        value: (command: string) => {
          if (command === "copy")
            state.legacy.push(
              (document.activeElement as HTMLTextAreaElement)?.value || "",
            );
          return legacyWorks;
        },
      });
    },
    { mode, legacyWorks },
  );
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/auth/session/")
      return route.fulfill({ json: { user: null, csrf: "clipboard-csrf" } });
    if (path === "/api/v1/tests/reports/" + id + "/")
      return route.fulfill({ json: report });
    if (path === "/api/v1/tests/reports/" + id + "/share/")
      return route.fulfill({ json: { url: sharedPath } });
    if (
      route.request().method() === "POST" &&
      path.startsWith("/api/v1/track/")
    )
      return route.fulfill({ json: { ok: true } });
    if (route.request().method() !== "GET")
      throw new Error("Unexpected write " + path);
    return route.continue();
  });
  await page.goto(reportPath);
  await expect(
    page.getByRole("heading", { name: "模型指纹测试报告", exact: true }),
  ).toBeVisible();
  return errors;
}

for (const mode of ["missing", "denied"] as const) {
  test(`report link copies through legacy fallback when clipboard is ${mode}`, async ({
    page,
  }) => {
    const errors = await setup(page, mode, true);
    await page.locator('[data-tool-report-action="link"]').first().click();
    const expected = new URL(sharedPath, page.url()).href;
    await expect
      .poll(() => page.evaluate(() => (window as any).__clipboardChecks.legacy))
      .toEqual([expected]);
    await expect(page.locator("#toast")).toHaveText("已复制");
    await expect(page.locator(".clipboard-dialog")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("modern clipboard remains preferred when available", async ({ page }) => {
  const errors = await setup(page, "modern", true);
  await page.locator('[data-tool-report-action="link"]').first().click();
  const expected = new URL(sharedPath, page.url()).href;
  await expect
    .poll(() => page.evaluate(() => (window as any).__clipboardChecks.modern))
    .toEqual([expected]);
  expect(
    await page.evaluate(() => (window as any).__clipboardChecks.legacy),
  ).toEqual([]);
  await expect(page.locator("#toast")).toHaveText("已复制");
  expect(errors).toEqual([]);
});

test("both copy methods failing presents selected text without a false success toast", async ({
  page,
}) => {
  const errors = await setup(page, "missing", false);
  const button = page.locator('[data-tool-report-action="link"]').first();
  await button.click();
  const dialog = page.getByRole("dialog", { name: "手动复制", exact: true });
  await expect(dialog).toBeVisible();
  const text = dialog.getByLabel("待复制内容");
  await expect(text).toHaveValue(new URL(sharedPath, page.url()).href);
  expect(
    await text.evaluate((el: HTMLTextAreaElement) => [
      el.selectionStart,
      el.selectionEnd,
    ]),
  ).toEqual([0, (await text.inputValue()).length]);
  await expect(page.locator("#toast")).not.toHaveText("已复制");
  await page.screenshot({
    path: "../verification/clipboard-manual-fallback.png",
    fullPage: true,
  });
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
  expect(errors).toEqual([]);
});

test("poster dialog supports selected-link fallback and downloading without image clipboard access", async ({
  page,
}) => {
  const errors = await setup(page, "missing", false);
  await page.locator('[data-tool-report-action="poster"]').first().click();
  const dialog = page.locator("dialog.report-share-dialog[open]");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("canvas")).toHaveAttribute("data-ready", "true");
  await dialog.locator('[data-share-action="copy"]').click();
  const input = dialog.getByLabel("完整结果链接");
  await expect(input).toHaveValue(new URL(sharedPath, page.url()).href);
  await expect(dialog.locator("#report-share-status")).toHaveText(
    "请复制已选中的完整链接",
  );
  expect(
    await input.evaluate((el: HTMLInputElement) => [
      el.selectionStart,
      el.selectionEnd,
    ]),
  ).toEqual([0, (await input.inputValue()).length]);
  await expect(page.locator(".clipboard-dialog")).toHaveCount(0);
  await dialog.locator('[data-share-action="image"]').click();
  await expect(dialog.locator("#report-share-status")).toContainText(
    "请下载海报",
  );
  const downloaded = page.waitForEvent("download");
  await dialog.locator('[data-share-action="download"]').click();
  expect((await downloaded).suggestedFilename()).toMatch(/分享海报\.png$/);
  expect(errors).toEqual([]);
});
