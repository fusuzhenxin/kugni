import { sitemapDocument, xmlResponse } from "@/lib/sitemap-data";
export const dynamic = "force-dynamic";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const body = await sitemapDocument((await params).name);
  return body === null
    ? new Response("Not found", { status: 404 })
    : xmlResponse(body);
}
