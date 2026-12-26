import { stationsData } from "@/lib/public-discovery";
import { siteURL } from "@/lib/server-api";
export const dynamic = "force-dynamic";
export async function GET() {
  const data = await stationsData();
  return Response.json({
    name: "KUGNI public discovery",
    version: "1.1",
    url: siteURL + "/developers/",
    dataAsOf: data.dataAsOf,
    transport: "read-only-http",
    mcp: { status: "not-available" },
    skills: ["kugni-find-relay", "kugni-check-relay"].map((name) => ({
      name,
      url: `${siteURL}/agent-kit/skills/${name}/SKILL.md`,
    })),
  });
}
