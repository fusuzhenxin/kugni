import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

const catalog = JSON.parse(
  readFileSync("tests/fixtures/test-content-catalog.json", "utf8"),
);
const defaults = JSON.parse(
  readFileSync("../shared/test-content-defaults.json", "utf8"),
);

async function fixtures(page: Page, readonly = false) {
  let writes = 0;
  const records: Record<string, any[]> = {
    "candy-questions": [
      {
        id: "question-fixture",
        name: "自定义数量题",
        version: 3,
        status: "启用",
        category: "数量关系",
        question: "2 + 2 等于多少？",
        optionA: "3",
        optionB: "4",
        optionC: "5",
        optionD: "6",
        correctAnswer: "B",
        explanation: "两个加两个等于四个。",
        sort: 10,
        maxTokens: 2500,
      },
    ],
    "test-prompts": Object.entries(defaults).map(
      ([slug, data]: [string, any]) => ({
        ...data,
        id: "test-prompt-" + slug,
        slug,
        status: "启用",
        version: 3,
      }),
    ),
  };
  const user = {
    id: "test-admin",
    name: "测试管理员",
    surface: "platform",
    permissions: [],
    profile: {},
    roleName: "管理员",
  };
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/auth/session/")
      return route.fulfill({ json: { user, csrf: "fixture-csrf" } });
    if (path === "/api/v1/admin/context/")
      return route.fulfill({
        json: {
          user,
          modules: catalog.modules.map((m: any) =>
            readonly ? { ...m, actions: ["view"], bulkActions: [] } : m,
          ),
          actions: catalog.actions,
          choices: {},
          permissions: [],
        },
      });
    const match = path.match(
      /^\/api\/v1\/admin\/records\/([^/]+)\/(?:([^/]+)\/)?$/,
    );
    if (match) {
      const [, module, id] = match;
      if (route.request().method() === "PATCH") {
        writes++;
        Object.assign(
          records[module].find((r) => r.id === id),
          route.request().postDataJSON().values,
        );
      }
      return route.fulfill({
        json: id
          ? records[module].find((r) => r.id === id)
          : {
              items: records[module],
              total: records[module].length,
              page: 1,
              pageSize: 20,
            },
      });
    }
    if (route.request().method() !== "GET")
      throw new Error("Unexpected write: " + path);
    return route.continue();
  });
  return { writes: () => writes };
}

test("question editor previews answers immediately and only saves on confirmation", async ({
  page,
}) => {
  const state = await fixtures(page);
  await page.goto("/admin/tests/candy-questions/");
  await page
    .locator(".row-actions")
    .getByRole("button", { name: "编辑", exact: true })
    .click();
  const dialog = page.locator("dialog[open]");
  const preview = dialog.getByLabel("题目实时预览");
  await expect(preview).toContainText("2 + 2 等于多少？");
  await dialog.getByLabel("题目正文", { exact: true }).fill("改成三个加三个？");
  await dialog.getByRole("combobox", { name: "标准答案", exact: true }).click();
  await page.getByRole("option", { name: "D", exact: true }).click();
  await expect(preview.locator('li[data-correct="true"]')).toContainText("D");
  await expect(preview).toContainText("改成三个加三个？");
  expect(state.writes()).toBe(0);
  await page.screenshot({
    path: "../verification/test-content-question-desktop.png",
    fullPage: true,
  });
  await dialog.getByRole("button", { name: "保存并更新" }).click();
  await expect(dialog).toBeHidden();
  expect(state.writes()).toBe(1);
});

test("pelican template previews replacement code and remains readable on mobile", async ({
  page,
}) => {
  const state = await fixtures(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/tests/prompts/");
  await page
    .locator("tbody tr")
    .filter({ hasText: "鹈鹕骑车" })
    .getByRole("button", { name: "编辑", exact: true })
    .click();
  const dialog = page.locator("dialog[open]");
  await dialog
    .getByLabel("提示词模板", { exact: true })
    .fill("绘制骑车动画 SVG，本轮校验码：{verification_code}");
  const preview = dialog.getByLabel("提示词实时预览");
  await expect(preview.locator("pre")).toContainText("本轮校验码：DEMO42");
  await expect(preview.locator("pre")).not.toContainText("{verification_code}");
  expect(state.writes()).toBe(0);
  expect(
    await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await preview.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "../verification/test-content-prompt-mobile.png",
    fullPage: true,
  });
});

test("unlimited token control updates preview and persists zero, with custom choices", async ({
  page,
}) => {
  const state = await fixtures(page);
  await page.goto("/admin/tests/prompts/");
  await page
    .locator("tbody tr")
    .filter({ hasText: "鹈鹕骑车" })
    .getByRole("button", { name: "编辑", exact: true })
    .click();
  const dialog = page.locator("dialog[open]");
  await dialog
    .getByRole("combobox", { name: "默认输出 token 上限", exact: true })
    .click();
  await page.getByRole("option", { name: "无上限", exact: true }).click();
  await expect(dialog.getByLabel("提示词实时预览").locator("dd")).toHaveText(
    "无上限",
  );
  await expect(dialog.getByRole("spinbutton")).toHaveCount(0);
  expect(state.writes()).toBe(0);
  await page.screenshot({
    path: "../verification/unlimited-output-desktop.png",
    fullPage: true,
  });
  await dialog.getByRole("button", { name: "保存并更新" }).click();
  await expect(dialog).toBeHidden();
  await page
    .locator("tbody tr")
    .filter({ hasText: "鹈鹕骑车" })
    .getByRole("button", { name: "编辑", exact: true })
    .click();
  await expect(
    dialog.getByRole("combobox", { name: "默认输出 token 上限", exact: true }),
  ).toHaveText("无上限");
  await dialog
    .getByRole("combobox", { name: "默认输出 token 上限", exact: true })
    .click();
  await page.getByRole("option", { name: "自定义上限", exact: true }).click();
  const input = dialog.getByRole("spinbutton");
  await input.fill("");
  await expect(input).toBeVisible();
  await input.fill("65536");
  await expect(dialog.getByLabel("提示词实时预览").locator("dd")).toHaveText(
    "65536 tokens",
  );
});

test("read-only prompt access provides preview without edit controls", async ({
  page,
}) => {
  await fixtures(page, true);
  await page.goto("/admin/tests/prompts/");
  await page.locator(".row-name").filter({ hasText: "糖果测试" }).click();
  const dialog = page.locator("dialog[open]");
  await expect(
    dialog.getByLabel("提示词实时预览").locator("pre"),
  ).toContainText("示例题：2 + 2 等于多少？");
  await expect(dialog.getByRole("button", { name: "保存并更新" })).toHaveCount(
    0,
  );
  await expect(dialog.locator("textarea")).toHaveCount(0);
});
