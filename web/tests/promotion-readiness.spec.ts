import {test,expect}from'@playwright/test';

test('pricing sends only the selected model and switching fetches another small snapshot',async({page,request})=>{
 const all=await(await request.get('/api/v1/public/pricing/')).json();
 const scopedResponse=await request.get('/api/v1/public/pricing/?model=gpt-6-astra');
 const scoped=await scopedResponse.json();
 expect(scoped.source.flatMap((s:any)=>s.rows).every((r:any)=>r.cells[0]==='gpt-6-astra')).toBeTruthy();
 expect((await scopedResponse.body()).length).toBeLessThan(JSON.stringify(all).length/3);
 const responses:string[]=[];page.on('response',r=>{if(r.url().includes('/public/pricing/?model='))responses.push(r.url())});
 await page.goto('/pricing/');
 await page.getByRole('combobox',{name:'选择模型',exact:true}).fill('gpt-6-astra');
 await page.locator('.public-model-option[data-model-id="gpt-6-astra"]').click();
 await expect(page.locator('.pc-provider').first()).toBeVisible();
 expect(responses.some(r=>r.includes('gpt-6-astra'))).toBeTruthy();
});

test('original articles render server HTML, diagrams, tables and Article metadata',async({page,request})=>{
 const response=await request.get('/articles/api-token-cache-price-comparison/');
 const html=await response.text();
 expect(response.status()).toBe(200);expect(html).toContain('输入、输出、缓存');expect(html).toContain('Article');
 await page.goto('/articles/');await expect(page.locator('.article-grid article')).toHaveCount(6);
 await page.locator('.article-grid a[href="/articles/api-token-cache-price-comparison/"]').click();
 await expect(page.locator('.article-table table').first()).toBeVisible();
 await expect(page.locator('.article-cover')).toHaveJSProperty('naturalWidth',1200);
 await page.screenshot({path:'../verification/promotion-article-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.goto('/en/articles/api-token-cache-price-comparison/');
 await expect(page.locator('h1')).toContainText('Comparing API prices');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 await page.screenshot({path:'../verification/promotion-article-mobile.png',fullPage:true});
});

test('campaign labels survive navigation without capturing private query parameters',async({page})=>{
 const events:any[]=[];await page.route('**/api/v1/track/events/',async route=>{events.push(route.request().postDataJSON());await route.fulfill({json:{ok:true}})});
 await page.goto('/?utm_source=veridrop&utm_medium=referral&utm_campaign=launch&api_key=should-not-be-collected');
 await expect.poll(()=>events.filter(r=>r.kind==='pageview').length).toBeGreaterThan(0);
 await page.goto('/articles/');
 await expect.poll(()=>events.filter(r=>r.kind==='pageview').length).toBeGreaterThan(1);
 const views=events.filter(r=>r.kind==='pageview');expect(views[0].utmSource).toBe('veridrop');expect(views.at(-1).utmCampaign).toBe('launch');expect(views.at(-1).entryPath).toBe('/');expect(JSON.stringify(events)).not.toContain('should-not-be-collected');
});
