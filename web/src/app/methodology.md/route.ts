import { documentResponse, markdownDocument } from "@/lib/public-discovery";
export const dynamic = "force-dynamic";
export async function GET() {
  return documentResponse((await markdownDocument("methodology"))!, true);
}
