import { discoveryJson } from "@/lib/discovery-http";
import { buildMcpDiscoveryDocument } from "@/lib/mcp-discovery";

export const dynamic = "force-static";

export function GET() {
  return discoveryJson(buildMcpDiscoveryDocument());
}
