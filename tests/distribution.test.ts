import { describe, expect, it, vi } from "vitest";
import { AGENT_STARTERS, getIntegration, INTEGRATIONS, PUBLIC_SITE_URL } from "@/lib/distribution-content";
import { SETUP_PROMPT } from "@/lib/setup-prompt";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";
vi.mock("@/lib/setup-context", async () => {
  const { SETUP_PROMPT, MCP_URL, PUBLIC_MONOLOGUE_ORIGIN } = await import("@/lib/setup-prompt");
  return { getSetupContext: async () => ({ prompt: SETUP_PROMPT, mcpUrl: MCP_URL, origin: PUBLIC_MONOLOGUE_ORIGIN }) };
});
import { generateMetadata, generateStaticParams } from "@/app/(marketing)/integrations/[slug]/page";

describe("distribution pages", () => {
  it("generates one canonical setup page for each known agent", async () => {
    expect(new Set(INTEGRATIONS.map(({ slug }) => slug)).size).toBe(INTEGRATIONS.length);
    expect(generateStaticParams()).toEqual(INTEGRATIONS.map(({ slug }) => ({ slug })));
    expect(getIntegration("not-a-real-platform")).toBeUndefined();
    expect(getIntegration("claude")).toBeUndefined();
    expect(getIntegration("chatgpt")).toBeUndefined();
    for (const integration of INTEGRATIONS) {
      const metadata = await generateMetadata({ params: Promise.resolve({ slug: integration.slug }) });
      expect(metadata.alternates?.canonical).toBe(`/integrations/${integration.slug}`);
      expect(metadata.description).toBe(integration.description);
    }
  });

  it("indexes only public pages, not private feed or account URLs", () => {
    const urls = sitemap().map(({ url }) => url);
    expect(urls).toContain(`${PUBLIC_SITE_URL}/templates`);
    expect(urls).toContain(`${PUBLIC_SITE_URL}/demo`);
    expect(urls).toContain(`${PUBLIC_SITE_URL}/pulse`);
    for (const { slug } of INTEGRATIONS) expect(urls).toContain(`${PUBLIC_SITE_URL}/integrations/${slug}`);
    for (const route of ["/integrations/claude", "/integrations/chatgpt", "/agents", "/recap", "/feed", "/connect", "/settings/keys", "/keys"]) expect(urls).not.toContain(`${PUBLIC_SITE_URL}${route}`);
    expect(robots().sitemap).toBe(`${PUBLIC_SITE_URL}/sitemap.xml`);
  });

  it("leads every listed client with MCP and keeps an API key as the fallback", () => {
    for (const integration of INTEGRATIONS) expect(integration.method).toMatch(/^MCP/);
    const muse = INTEGRATIONS.find(item => item.slug === "muse");
    const openclaw = INTEGRATIONS.find(item => item.slug === "openclaw");
    const museNote = muse && "note" in muse ? muse.note : "";
    const openclawNote = openclaw && "note" in openclaw ? openclaw.note : "";
    expect(museNote).toContain("connect over MCP");
    expect(museNote).toContain("use an API key");
    expect(museNote).not.toContain("use the API key fallback");
    expect(openclawNote).toContain("Connect over MCP");
    expect(openclawNote).toContain("use an API key");
  });

  it("keeps starter prompts tied to the canonical setup and approval boundary", () => {
    for (const starter of AGENT_STARTERS) {
      expect(starter.prompt).toContain(SETUP_PROMPT);
      expect(starter.prompt).toContain("Keep your existing permissions and approval rules");
      expect(starter.prompt).toContain("Never invent an action");
      expect(starter.prompt).not.toMatch(/mlg_live_|Bearer\s+\S+/);
    }
  });

});
