import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { createPresentation } from "../src/presentation/render.mjs";

// Render real homepage templates with isolated report fixtures. The links then
// navigate to the actual result route, whose report API is intercepted below.
async function homepage(
  page: Page,
  request: APIRequestContext,
  locale = "zh-CN",
  empty = false,
) {
  const get = async (path: string) =>
    (await request.get("/api/v1/public/" + path)).json();
  const [catalog, stations, pricing, content, original] = await Promise.all([
    get("catalog/"),
    get("stations/?page_size=100"),
    get("pricing/"),
    get("content/?path=/"),
    request.get("/"),
  ]);
  const station = stations.items[0];
  const reports = [
    {
      id: "home-card-first",
      stationId: station.id,
      model: "gpt-card-first",
      type: "中转站检测",
      score: 95,
    },
    {
      id: "home-card-second",
      stationId: station.id,
      model: "gpt-card-second",
      type: "糖果测试",
      score: 0,
    },
    {
      id: "home-card-third",
      stationId: station.id,
      model: "gpt-card-third",
      type: "中转站检测",
      score: 82,
    },
    {
      id: "home-card-fingerprint",
      stationId: null,
      model: "claude-card-fingerprint",
      type: "模型指纹",
      score: null,
    },
  ].map((r) => ({ ...r, date: "2026-11-27T01:00:00Z" }));
  const payload = {
    locale,
    path: "/",
    query: "",
    catalog,
    stations: stations.items,
    pricing,
    content,
    plans: [],
    // Newer unscored results must not push scored cards out of the first three.
    reports: empty ? [] : [reports[3], ...reports.slice(0, 3)],
  };
  const view = createPresentation(payload);
  const styles = (
    (await original.text()).match(/<link\b[^>]*rel="stylesheet"[^>]*>/g) || []
  ).join("");
  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8">${styles}</head><body><div class="public-site">${view.header}<main>${view.main}</main>${view.footer}</div></body></html>`;
  const path = locale === "en" ? "/en/" : "/";
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      route.request().resourceType() === "document" &&
      url.pathname === path
    ) {
      await route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: html,
      });
      return;
    }
    if (url.pathname.startsWith("/api/v1/tests/reports/home-card-")) {
      await route.fulfill({
        status: 401,
        json: { detail: "Public result fixture" },
      });
      return;
    }
    if (url.pathname.startsWith("/api/v1/public/reports/home-card-")) {
      const report = reports.find((r) =>
        url.pathname.endsWith("/" + r.id + "/"),
      )!;
      await route.fulfill({
        json: {
          ...report,
          visibility: "公开可见",
          evidence: {
            version: "card-fixture-v1",
            success: true,
            complete: true,
            protocol: "OpenAI Chat Completions",
            checks: [],
            samples: [],
            correct: 0,
            total: 5,
            answered: 5,
            requestCount: 5,
          },
        },
      });
      return;
    }
    await route.continue();
  });
  await page.goto(path);
  return { reports: reports.slice(0, 3), path };
}

for (const locale of ["zh-CN", "en"]) {
  test(`recent reports link to each exact result, including two tests of one station (${locale})`, async ({
    page,
    request,
  }) => {
    const { reports, path } = await homepage(page, request, locale);
    const prefix = locale === "en" ? "/en" : "";
    const cards = page.locator(".recent-tests a.workspace-update");
    await expect(cards).toHaveCount(3);
    for (let i = 0; i < reports.length; i++)
      await expect(cards.nth(i)).toHaveAttribute(
        "href",
        `${prefix}/tools/api-check/reports/${reports[i].id}/`,
      );
    await expect(cards.nth(1).locator(".recent-test-score > b")).toContainText(
      "0",
    );
    await expect(cards.nth(2)).not.toContainText("待检测");
    await expect(cards.nth(2).locator(".recent-test-score > b")).toContainText(
      "82",
    );
    await expect(page.locator('a[href*="home-card-fingerprint"]')).toHaveCount(
      0,
    );
    for (const index of [0, 1]) {
      if (index) await page.goto(path);
      const destinations: string[] = [];
      const navigation = (request: any) => {
        if (request.resourceType() === "document")
          destinations.push(new URL(request.url()).pathname);
      };
      page.on("request", navigation);
      await page.locator(".recent-tests a.workspace-update").nth(index).click();
      await expect(page).toHaveURL(
        new RegExp(`${prefix}/tools/api-check/reports/${reports[index].id}/$`),
      );
      await expect(page.locator("main")).toContainText(reports[index].model);
      page.off("request", navigation);
      expect(destinations).toEqual([
        `${prefix}/tools/api-check/reports/${reports[index].id}/`,
      ]);
    }
  });
}

test("missing reports never produce placeholder result links", async ({
  page,
  request,
}) => {
  await homepage(page, request, "zh-CN", true);
  await expect(page.locator(".recent-tests-empty")).toContainText(
    "暂无公开实测报告",
  );
  await expect(page.locator(".recent-tests a")).toHaveCount(0);
  await expect(
    page.locator('a[href*="/reports/null/"],a[href*="/reports/undefined/"]'),
  ).toHaveCount(0);
});
