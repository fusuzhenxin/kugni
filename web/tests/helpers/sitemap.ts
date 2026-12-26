import type { APIRequestContext } from "@playwright/test";

export async function sitemapXML(request: APIRequestContext) {
  const root = await (await request.get("/sitemap.xml")).text();
  if (!root.includes("<sitemapindex")) return root;
  const maps = [...root.matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    (m) => new URL(m[1]).pathname,
  );
  const bodies = [root];
  for (const path of maps) bodies.push(await (await request.get(path)).text());
  return bodies.join("\n");
}
