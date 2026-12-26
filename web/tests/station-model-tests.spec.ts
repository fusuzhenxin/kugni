import { test, expect, type Page } from "@playwright/test";

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="#b9e9ee"/><circle cx="650" cy="90" r="40" fill="#fff3ae"/><path d="M0 380Q300 250 800 370V600H0Z" fill="#91c1ad"/><g fill="none" stroke="#294c61" stroke-width="9"><circle cx="250" cy="440" r="90"/><circle cx="550" cy="440" r="90"/><path d="m250 440 100-150 100 150H250l150-120h100l50 120" stroke="#de8a61"/></g><ellipse cx="390" cy="240" rx="80" ry="45" fill="white"/><path d="m400 240 40-120q30-30 40 20l-30 95" fill="white"/><path d="m470 140 120 30-130 25Z" fill="#f2c768"/><text x="24" y="570" font-size="18">UI TEST FIXTURE</text></svg>';

async function mockHistory(page: Page, failOnce = false) {
  let failing = failOnce;
  await page.route(
    /\/api\/v1\/public\/stations\/[^/]+\/model-tests\//,
    async (route) => {
      if (failing) {
        return route.fulfill({
          status: 503,
          json: { detail: "暂时无法读取检测记录" },
        });
      }
      const query = new URL(route.request().url()).searchParams;
      const family = query.get("family") || "GPT",
        kind = query.get("kind") || "fingerprint",
        number = Number(query.get("page") || 1);
      const model =
        query.get("model") ||
        (family === "Claude" ? "claude-opus-test" : "gpt-6.1-sol");
      const count = failOnce
        ? 0
        : kind === "pelican"
          ? number === 1
            ? 6
            : 2
          : number === 1
            ? 20
            : 5;
      const items = Array.from({ length: count }, (_, i) => ({
        id: "ui-" + kind + "-" + i,
        model,
        group: "Standard",
        type: kind === "pelican" ? "鹈鹕测试" : "模型指纹",
        date: new Date(Date.UTC(2026, 11, 1, 10 - i)).toISOString(),
        href: "/tools/api-check/reports/ui-example/",
        state: kind === "pelican" ? "generated" : i % 4 ? "match" : "different",
        complete: true,
        elapsedMs: 42000 + i * 1000,
        artworkUrl:
          kind === "pelican"
            ? "/api/v1/public/reports/ui-animation-" + i + "/artwork/"
            : undefined,
        animationDetected: true,
        codePresent: i % 3 !== 0,
        fingerprint: {
          prediction: model,
          predictionName: model,
          probability: 0.96,
          usedOutputs: 3,
          bank: { models: 76 },
          candidates: [
            { model, probability: 0.96 },
            { model: "gpt-6-sol", probability: 0.03 },
            { model: "gpt-6.2-astra", probability: 0.01 },
          ],
        },
      }));
      await route.fulfill({
        json: {
          station: { name: "UI fixture" },
          family,
          kind,
          model,
          group: query.get("group") || "Standard",
          models: [
            {
              model: family === "Claude" ? "claude-opus-test" : "gpt-6.1-sol",
              group: "Standard",
            },
            { model: "gpt-6.2-astra", group: "Alternate" },
          ],
          items,
          total: failOnce ? 0 : kind === "pelican" ? 8 : 25,
          page: number,
          pageSize: kind === "pelican" ? 6 : 20,
        },
      });
    },
  );
  await page.route(
    /\/api\/v1\/public\/reports\/ui-animation-[\d]+\/artwork\//,
    (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: {
          "Content-Security-Policy":
            "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        },
        body:
          "<!doctype html><style>html,body{height:100%;margin:0}svg{width:100%;height:100%}</style>" +
          svg,
      }),
  );
  return () => {
    failing = false;
  };
}

for (const locale of ["", "/en"])
  for (const width of [1440, 390]) {
    test(`station history dialog ${locale || "zh"} at ${width}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockHistory(page);
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(locale + "/");
      const open = page
        .locator('[data-station-tests][data-test-kind="fingerprint"]')
        .first();
      await open.click();
      const dialog = page.locator("dialog.station-test-dialog[open]");
      await expect(dialog).toBeVisible();
      await expect(dialog.locator(".station-fingerprint-card")).toHaveCount(20);
      const picker = dialog.locator(".station-tests-picker");
      await picker.locator("summary").focus();
      await page.keyboard.press("ArrowDown");
      await expect(picker.getByRole("option").first()).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(dialog.locator(".station-tests-overview strong")).toHaveText(
        "gpt-6.2-astra",
      );
      await picker.locator("summary").click();
      await page.keyboard.press("Escape");
      await expect(picker).not.toHaveAttribute("open", "");
      await expect(dialog).toBeVisible();
      expect(
        await dialog.evaluate(
          (node) => node.scrollWidth <= node.clientWidth + 1,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `../verification/station-tests-fingerprint-${locale ? "en" : "zh"}-${width}.png`,
      });
      await dialog.locator(".station-tests-pagination button").last().click();
      await expect(dialog.locator(".station-fingerprint-card")).toHaveCount(5);
      await dialog
        .locator(".station-tests-families button", { hasText: "Claude" })
        .click();
      await expect(dialog.locator(".station-tests-overview strong")).toHaveText(
        "claude-opus-test",
      );
      await dialog.locator(".station-tests-tabs button").last().click();
      await expect(dialog.locator(".station-pelican-card")).toHaveCount(6);
      await page.screenshot({
        path: `../verification/station-tests-pelican-${locale ? "en" : "zh"}-${width}.png`,
      });
      await dialog.locator(".station-pelican-image > button").first().click();
      await expect(page.locator(".station-art-preview[open]")).toBeVisible();
      await expect(page.locator(".station-art-preview iframe")).toHaveAttribute(
        "sandbox",
        "",
      );
      await page.keyboard.press("Escape");
      await expect(page.locator(".station-art-preview")).toHaveCount(0);
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(open).toBeFocused();
      await page.locator('[data-action="theme"]').click();
      await open.click();
      await expect(page.locator(".public-site")).toHaveAttribute(
        "data-theme",
        "dark",
      );
      await expect(page.locator(".station-fingerprint-card")).toHaveCount(20);
      await page.screenshot({
        path: `../verification/station-tests-dark-${locale ? "en" : "zh"}-${width}.png`,
      });
      expect(errors).toEqual([]);
    });
  }

test("model history error can retry into an honest empty state", async ({
  page,
}) => {
  const recover = await mockHistory(page, true);
  await page.goto("/");
  await page
    .locator('[data-station-tests][data-test-kind="fingerprint"]')
    .first()
    .click();
  const dialog = page.locator(".station-test-dialog[open]");
  await expect(dialog.getByRole("alert")).toBeVisible();
  recover();
  await dialog.getByRole("button", { name: "重试", exact: true }).click();
  await expect(dialog.locator("h3")).toHaveText("暂无公开检测记录");
  await expect(
    dialog.locator(".station-fingerprint-card,.station-pelican-card"),
  ).toHaveCount(0);
});
