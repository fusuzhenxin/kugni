import { sitemapIndex, xmlResponse } from "@/lib/sitemap-data";
export const dynamic = "force-dynamic";
export async function GET() {
  return xmlResponse(await sitemapIndex());
}
