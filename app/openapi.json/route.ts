import { discoveryJson } from "@/lib/discovery-http";
import { buildOpenApiDocument } from "@/lib/openapi";

export const dynamic = "force-static";

export function GET() {
  return discoveryJson(buildOpenApiDocument());
}
