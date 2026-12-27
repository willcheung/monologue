import { llmsFullTxtResponse } from "@/lib/llms-txt";

export const dynamic = "force-static";

export function GET() {
  return llmsFullTxtResponse();
}
