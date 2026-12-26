import "server-only";
import { unstable_cache } from "next/cache";
import { canonical, serverApi, siteURL } from "./server-api";
import { getPublicCommon, type PublicCommon } from "./public-data";
import { getPublicSEO } from "./public-seo";

export const groups = [
  "pages",
  "stations",
  "models",
  "plans",
  "content",
] as const;
export type SitemapGroup = (typeof groups)[number];
type Row = {
  path: string;
  updated: string | null;
  group: SitemapGroup;
  allowIndex: boolean;
  direct: boolean;
  englishReady: boolean;
};
const tags = [
  "sitemap",
  "translations",
  "stations",
  "models",
  "content",
  "imported-catalog",
];
const chunkSize = 1000;
const escape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

export async function sitemapRows() {
  return (
    await serverApi<{ items: Row[] }>("/public/sitemap/", tags)
  ).items.filter((r) => r.allowIndex);
}

function lastModified(rows: Row[]) {
  const dates = rows
    .map((r) => r.updated)
    .filter((d): d is string => !!d && Number.isFinite(Date.parse(d)));
  return dates.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}

export async function sitemapIndex() {
  const rows = await sitemapRows();
  const maps: string[] = [];
  for (const group of groups) {
    const members = rows.filter((r) => r.group === group);
    if (!members.length) continue;
    const updated = lastModified(members);
    for (const locale of ["zh", "en"])
      for (
        let shard = 1;
        shard <= Math.ceil(members.length / chunkSize);
        shard++
      ) {
        const name = `${group}-${locale}${shard > 1 ? "-" + shard : ""}.xml`;
        maps.push(
          `<sitemap><loc>${escape(siteURL + "/sitemaps/" + name)}</loc>${updated ? `<lastmod>${escape(updated)}</lastmod>` : ""}</sitemap>`,
        );
      }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${maps.join("")}</sitemapindex>`;
}

const englishRows = unstable_cache(
  async (group: SitemapGroup) => {
    const rows = (await sitemapRows()).filter((r) => r.group === group);
    // Share the public base data within this generation. React's request cache
    // alone does not deduplicate work inside a Route Handler.
    const common = new Map<boolean, Promise<PublicCommon>>();
    const eligible: Row[] = [];
    for (let offset = 0; offset < rows.length; offset += 6) {
      const batch = await Promise.all(
        rows.slice(offset, offset + 6).map(async (row) => {
          if (row.direct) return row.englishReady ? row : null;
          const path = row.path.replace(/\/$/, "") || "/";
          const fullPricing =
            path === "/pricing" || /^\/models\/[^/]+$/.test(path);
          if (!common.has(fullPricing))
            common.set(fullPricing, getPublicCommon(fullPricing));
          try {
            const seo = await getPublicSEO(
              path,
              await common.get(fullPricing)!,
            );
            return seo.allowIndex && seo.englishReady ? row : null;
          } catch (error) {
            // Cache infrastructure/content failures must not publish a partial map
            // as a complete successful response. A later request can retry.
            throw new Error(`Could not verify English sitemap page ${path}`, {
              cause: error,
            });
          }
        }),
      );
      eligible.push(...batch.filter((r): r is Row => !!r));
    }
    return eligible;
  },
  ["sitemap-english-v1"],
  { revalidate: 120, tags },
);

export async function sitemapDocument(name: string) {
  const match =
    /^(pages|stations|models|plans|content)-(zh|en)(?:-([2-9]\d*|1\d+))?\.xml$/.exec(
      name,
    );
  if (!match) return null;
  const group = match[1] as SitemapGroup,
    locale = match[2],
    shard = Number(match[3] || 1);
  const candidates = (await sitemapRows()).filter((r) => r.group === group);
  if (!candidates.length || shard > Math.ceil(candidates.length / chunkSize))
    return null;
  // Split a stable candidate slice first; an unfinished translation never
  // changes another shard's Chinese membership or publishes a thin English URL.
  const members = candidates.slice((shard - 1) * chunkSize, shard * chunkSize);
  const allowed =
    locale === "en"
      ? new Set((await englishRows(group)).map((r) => r.path))
      : null;
  const urls = members
    .filter((r) => !allowed || allowed.has(r.path))
    .map((row) => {
      const path =
        locale === "en"
          ? "/en" + (row.path === "/" ? "/" : row.path)
          : row.path;
      const date = lastModified([row]);
      return `<url><loc>${escape(canonical(path))}</loc>${date ? `<lastmod>${escape(date)}</lastmod>` : ""}</url>`;
    });
  // Language alternates remain on each HTML page, using the same readiness
  // gate. Sitemaps only list canonical indexable URLs, without filter variants.
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join("")}</urlset>`;
}

export function xmlResponse(body: string) {
  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control":
        "public, max-age=0, s-maxage=120, stale-while-revalidate=600",
    },
  });
}
