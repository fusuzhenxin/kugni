import { discoveryJSON } from "@/lib/public-discovery";
export const dynamic = "force-dynamic";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const match = /^(stations|models|pricing|methodology)\.json$/.exec(
    (await params).file,
  );
  const data = match ? await discoveryJSON(match[1]) : null;
  return data === null
    ? new Response("Not found", { status: 404 })
    : Response.json(data, {
        headers: {
          "Cache-Control":
            "public, max-age=0, s-maxage=120, stale-while-revalidate=600",
        },
      });
}
