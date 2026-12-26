import { test, expect } from "@playwright/test";
import { getToolContent } from "../src/presentation/tool-content.mjs";

const paths = [
  "/tools/api-check",
  "/tools/candy-test",
  "/tools/model-fingerprint",
];

for (const locale of ["zh-CN", "en"]) {
  for (const path of paths) {
    test(`${locale} ${path}: guide, metadata and FAQ are readable without JavaScript`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        javaScriptEnabled: false,
        viewport: { width: locale === "en" ? 390 : 1440, height: 900 },
      });
      const page = await context.newPage();
      try {
        const tool = getToolContent(path, locale)!;
        const response = await page.goto(
          `${locale === "en" ? "/en" : ""}${path}/`,
          { waitUntil: "domcontentloaded" },
        );
        expect(response?.status()).toBe(200);
        await expect(page).toHaveTitle(`${tool.title} · KUGNI`);
        await expect(page.locator('meta[name="description"]')).toHaveAttribute(
          "content",
          tool.description,
        );
        await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
          "content",
          tool.title,
        );
        await expect(page.locator('meta[name="keywords"]')).toHaveAttribute(
          "content",
          tool.keywords.join(","),
        );
        await expect(page.locator("h1")).toHaveCount(1);
        await expect(page.locator(".tool-guide")).toHaveCount(1);
        await expect(page.locator("#tool-guide-heading")).toHaveText(
          tool.heading,
        );
        await expect(page.locator(".tool-guide-faq details")).toHaveCount(4);
        const disclosure = page.locator(".tool-guide-disclosure");
        await expect(disclosure).not.toHaveAttribute("open");
        await expect(page.locator(".tool-guide-body")).toBeHidden();
        await expect
          .poll(() =>
            page
              .locator(".tool-guide")
              .evaluate((element) => element.getBoundingClientRect().height),
          )
          .toBeLessThan(160);
        // The complete guide and FAQ already exist in the initial HTML.
        await expect(page.locator(".tool-guide-body")).toContainText(
          tool.overview,
        );
        await disclosure.locator(":scope > summary").click();
        await expect(page.locator(".tool-guide-body")).toBeVisible();
        const json = await page
          .locator('script[type="application/ld+json"]')
          .allTextContents();
        const faq = json
          .map((text) => JSON.parse(text))
          .filter((item) => item["@type"] === "FAQPage");
        expect(faq).toHaveLength(1);
        expect(faq[0].inLanguage).toBe(locale);
        expect(faq[0].mainEntity).toHaveLength(tool.faq.length);
        for (const [index, [question, answer]] of tool.faq.entries()) {
          const details = page.locator(".tool-guide-faq details").nth(index);
          await expect(details.locator("summary")).toContainText(question);
          await expect(details.locator("p")).toHaveText(answer);
          expect(faq[0].mainEntity[index].name).toBe(question);
          expect(faq[0].mainEntity[index].acceptedAnswer.text).toBe(answer);
        }
        for (const sibling of paths.filter((target) => target !== path)) {
          await expect(
            page.locator(
              `.tool-guide-related a[href="${locale === "en" ? "/en" : ""}${sibling}/"]`,
            ),
          ).toHaveCount(1);
        }
        // English publication keeps the existing completeness gate.
        await expect(page.locator('meta[name="robots"]')).not.toHaveAttribute(
          "content",
          /noindex/,
        );
        if (locale === "en") {
          expect(await page.locator(".tool-guide").textContent()).not.toMatch(
            /[\u3400-\u9fff]/,
          );
        }
        await expect(
          page.locator(
            path === "/tools/api-check" ? "#check-form" : "#model-test-form",
          ),
        ).toBeVisible();
        await page
          .locator(".tool-guide-faq details")
          .nth(1)
          .locator("summary")
          .click();
        await expect(
          page.locator(".tool-guide-faq details").nth(1).locator("p"),
        ).toBeVisible();
        await disclosure.locator(":scope > summary").focus();
        await page.keyboard.press("Enter");
        await expect(page.locator(".tool-guide-body")).toBeHidden();
      } finally {
        await context.close();
      }
    });
  }
}

test("tool guides retain the original forms and fit mobile and dark layouts", async ({
  page,
}) => {
  let testRequests = 0;
  await page.route("**/api/v1/tests/**", (route) => {
    if (route.request().method() === "POST") testRequests++;
    return route.continue();
  });
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto(path + "/", { waitUntil: "domcontentloaded" });
      await expect(page.locator(".tool-guide")).toBeVisible();
      // Visible SSR content is not evidence that React's delegated handlers are ready.
      await expect(page.locator(".public-model-toggle").first()).toBeVisible();
      await page.locator(".tool-guide-disclosure > summary").click();
      await expect(page.locator(".tool-guide-body")).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        )
        .toBe(true);
      const columnCount = await page
        .locator(".tool-guide-columns")
        .evaluate(
          (element) =>
            getComputedStyle(element).gridTemplateColumns.split(" ").length,
        );
      expect(columnCount).toBe(width === 390 ? 1 : 2);
      const lightColor = await page
        .locator(".tool-guide")
        .evaluate((element) => getComputedStyle(element).color);
      await page
        .locator(".public-site")
        .evaluate((element) => element.setAttribute("data-theme", "dark"));
      const colors = await page.locator(".tool-guide").evaluate((element) => ({
        actual: getComputedStyle(element).color,
        token: getComputedStyle(element).getPropertyValue("--ink").trim(),
      }));
      expect(colors.actual).not.toBe("rgba(0, 0, 0, 0)");
      expect(colors.actual).not.toBe(lightColor);
      expect(colors.token).toBeTruthy();
      if (path === "/tools/model-fingerprint") {
        await page.getByRole("tab", { name: "手动粘贴回答" }).click();
        await expect(page.locator("#model-test-manual-form")).toBeVisible();
        await expect(page.locator(".tool-guide")).toHaveCount(1);
        await page.getByRole("tab", { name: "API 自动检测" }).click();
        await expect(page.locator("#model-test-form")).toBeVisible();
      }
    }
  }
  expect(testRequests).toBe(0);
});
