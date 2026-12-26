import { test, expect } from "@playwright/test";

for (const locale of ["", "/en"])
  for (const width of [1440, 390]) {
    test(`homepage categories filter without navigation ${locale || "zh"} ${width}`, async ({
      page,
      request,
    }) => {
      const catalog = await (
        await request.get("/api/v1/public/catalog/")
      ).json();
      await page.setViewportSize({ width, height: 950 });
      await page.goto(locale + "/");
      const initialUrl = page.url();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      let navigations = 0;
      page.on("request", (r) => {
        if (r.isNavigationRequest() && r.resourceType() === "document")
          navigations++;
      });
      const choices = page.locator(".catalog-categories .category-chip");
      await expect(choices.first()).toHaveAttribute("type", "button");
      for (let index = 0; index < catalog.categories.length; index++) {
        const category = catalog.categories[index];
        const expected = await (
          await request.get(
            "/api/v1/public/stations/?page_size=100&category=" +
              encodeURIComponent(category.slug),
          )
        ).json();
        const choice = choices.nth(index + 1);
        await expect(choice).toHaveAttribute("data-value", category.name);
        await choice.click();
        await expect(choice).toHaveAttribute("aria-pressed", "true");
        await expect(choice).toBeFocused();
        const names = page.locator(".service-ledger [data-station-detail]");
        await expect(names).toHaveCount(Math.min(20, expected.items.length));
        const actual = await names.evaluateAll((links) =>
          links
            .map((link) => new URL((link as HTMLAnchorElement).href).pathname)
            .sort(),
        );
        expect(actual).toEqual(
          expected.items
            .slice(0, 20)
            .map((s: { slug: string }) => locale + "/stations/" + s.slug + "/")
            .sort(),
        );
        expect(page.url()).toBe(initialUrl);
        await expect(page.locator(".home-search-launcher")).toHaveCount(1);
        if (!expected.items.length) {
          await page.locator(".empty [data-action=reset]").click();
          await expect(choices.first()).toHaveAttribute("aria-pressed", "true");
        }
      }
      await choices.first().click();
      await page.locator(".catalog-payment .filter-trigger").click();
      await page.locator("[data-menu=payment][data-value=alipay]").click();
      await page.locator(".result-controls .filter-trigger").click();
      await page.locator("[data-menu=sort][data-value=models]").click();
      await page.locator("[data-action=view][data-value=grid]").click();
      const enterpriseIndex = catalog.categories.findIndex(
        (c: { slug: string }) => c.slug === "enterprise",
      );
      await choices.nth(enterpriseIndex + 1).click();
      await expect(
        page.locator("[data-menu=payment][data-value=alipay]"),
      ).toHaveAttribute("aria-selected", "true");
      await expect(
        page.locator("[data-menu=sort][data-value=models]"),
      ).toHaveAttribute("aria-selected", "true");
      await expect(
        page.locator("[data-action=view][data-value=grid]"),
      ).toHaveClass(/active/);
      expect(page.url()).toBe(initialUrl);
      expect(navigations).toBe(0);
      expect(errors).toEqual([]);
    });
  }

test("category directory pages keep their independent links and backend membership", async ({
  page,
  request,
}) => {
  const expected = await (
    await request.get(
      "/api/v1/public/stations/?page_size=100&category=enterprise",
    )
  ).json();
  await page.goto("/stations/categories/enterprise/");
  await expect(
    page.locator(
      '.catalog-categories a[href="/stations/categories/public-service/"]',
    ),
  ).toHaveCount(1);
  await expect(page.locator(".service-ledger .table-name")).toHaveCount(
    Math.min(20, expected.items.length),
  );
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
    "href",
    "https://www.kugni.com/stations/categories/enterprise/",
  );
});
