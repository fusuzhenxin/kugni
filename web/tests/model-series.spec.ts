import {test, expect} from '@playwright/test';

for (const [prefix, family, slug] of [['','GPT','openai'], ['/en','Claude','claude']]) {
  test(`family overview has real counts and version links ${slug}`, async ({page, request}) => {
    const catalog = await (await request.get('/api/v1/public/model-directory/?family='+family)).json();
    expect(catalog.total).toBeGreaterThan(0);
    await page.goto(prefix+'/models/'+slug+'/');
    const overview=page.locator('.model-series');
    await expect(overview).toBeVisible();
    await expect(overview.locator('.atlas-pricing, .atlas-capabilities')).toHaveCount(0);
    await expect(overview).not.toContainText(/演示|示例单价|知识截止|最大输出/);
    await expect(overview.locator('.series-facts > div').nth(1).locator('strong')).toHaveText(String(catalog.total));
    await expect(page.locator('.service-ledger [data-station-detail]')).toHaveCount(20);
    const link=overview.locator('.series-model-links a').first();
    const href=await link.getAttribute('href');
    expect(href).toMatch(new RegExp('^'+prefix+'/models/[^/]+/$'));
    await link.click();
    await expect(page).toHaveURL(new RegExp(href!));
    await expect(page.locator('.catalog-model-heading h1')).toBeVisible();
  });
}

test('family model links work without JS and fit phone and dark mode', async ({browser}) => {
  const context=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
  try {
    const page=await context.newPage();
    await page.goto('/models/openai/');
    await expect(page.locator('.series-model-links a')).toHaveCount(8);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
    await page.screenshot({path:'../verification/model-series-mobile.png',fullPage:true});
    await page.locator('.series-model-links a').first().click();
    await expect(page.locator('.catalog-model-heading h1')).toBeVisible();
    await page.setViewportSize({width:1440,height:960});
    await page.goto('/models/openai/');
    await page.locator('.public-site').evaluate(el=>el.setAttribute('data-theme','dark'));
    await page.screenshot({path:'../verification/model-series-desktop-dark.png',fullPage:true});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1441);
  } finally {await context.close();}
});
