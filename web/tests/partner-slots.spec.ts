import { expect, test } from "@playwright/test";

for (const slot of ["listTop", "sponsor"] as const) {
  test(`first page load renders ${slot} without rank advertisements`, async ({
    page,
  }) => {
    // Read-only UI fixture: it never creates a campaign or writes analytics.
    await page.route("**/api/v1/public/advertising/", (route) =>
      route.fulfill({
        json: {
          rankTop: [],
          sponsor: [],
          listTop: [],
          footer: [],
          [slot]: [
            {
              id: "ui-readonly-first-load",
              name: "首屏展示检查",
              description: "未创建真实投放",
              target: "https://example.invalid/",
              start: "2026-12-01",
              end: "2027-12-01",
              placement: slot === "listTop" ? "list_top" : "sponsor",
            },
          ],
        },
      }),
    );
    await page.route("**/api/v1/public/advertising/events/", (route) =>
      route.fulfill({ json: { ok: true } }),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(slot === "listTop" ? "/stations/" : "/");
    const card = page.locator(
      slot === "listTop"
        ? '[data-partner-slot="list_top"] .partner-card'
        : ".partner-corners .partner-card",
    );
    await expect(card).toBeVisible();
    await expect(card).toContainText("首屏展示检查");
    await page.addStyleTag({
      content: ".advert-card,.advert-section{display:none!important}",
    });
    await expect(card).toBeVisible();
  });
}
