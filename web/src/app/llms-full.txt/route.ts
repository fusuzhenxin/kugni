import { documentResponse, llmsFull } from "@/lib/public-discovery";
export const dynamic = "force-dynamic";
export async function GET() {
  return documentResponse(await llmsFull());
}
