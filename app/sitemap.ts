import { billingEnabled } from "@/lib/billing-config";
import type { MetadataRoute } from "next";
import { INTEGRATIONS, PUBLIC_SITE_URL } from "@/lib/distribution-content";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/demo", "/pulse", "/integrations", "/templates", "/developers", "/agent-setup", "/llms.txt", "/llms-full.txt", "/privacy", "/terms", ...(billingEnabled() ? ["/pricing"] : []), ...INTEGRATIONS.map(({ slug }) => `/integrations/${slug}`)]
    .map((path) => ({ url: `${PUBLIC_SITE_URL}${path}` }));
}
