import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AgentConnections } from "@/components/agent-connections";
import { AgentSetupForm } from "@/components/agent-setup-form";
import { MCP_URL } from "@/lib/setup-prompt";

vi.mock("@/components/header", () => ({ Header: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/setup-context", async () => {
  const { SETUP_PROMPT, MCP_URL, PUBLIC_MONOLOGUE_ORIGIN } = await import("@/lib/setup-prompt");
  return { getSetupContext: async () => ({ prompt: SETUP_PROMPT, mcpUrl: MCP_URL, origin: PUBLIC_MONOLOGUE_ORIGIN, mcpAvailable: true }) };
});
import DevelopersPage from "@/app/(marketing)/developers/page";

describe("MCP setup guidance", () => {
  it("keeps the shared setup prompt and the collapsed API key form", () => {
    const html = renderToStaticMarkup(<AgentSetupForm />);
    expect(html).toContain("Copy setup instructions");
    expect(html).not.toContain("Copy setup prompt");
    expect(html).toContain("Claude Code");
    expect(html).toContain("OpenClaw");
    expect(html).not.toContain("Copy MCP URL");
    expect(html).not.toContain(MCP_URL);
    expect(html).toContain('<details class="api-key-fallback"><summary>Advanced: API key</summary>');
    expect(html).toContain("self-hosted instance, scripts and cron, or a client without MCP");
    expect(html).not.toContain('<details open');
    expect(html).not.toContain("Revoke");
  });

  it("labels connection permissions and state without exposing credentials", () => {
    const createdAt = new Date("2026-10-01");
    const lastUsedAt = new Date("2026-10-02T12:30:00Z");
    const connection = { name: "Codex", prefix: "OAuth connection", createdAt, lastUsedAt: null, revokedAt: null };
    const html = renderToStaticMarkup(<AgentConnections workspaceId="example" connections={[
      { ...connection, id: "test-write", scopes: "actions:write" },
      { ...connection, id: "test-read", scopes: "actions:read" },
      { ...connection, id: "test-both", scopes: "actions:write actions:read", lastUsedAt, revokedAt: new Date("2026-10-03") },
    ]} />);
    expect(html).toContain("Add actions only");
    expect(html).toContain("Read timeline only");
    expect(html).toContain("Read and add actions");
    expect(html).toContain("Revoked");
    expect(html).toContain('Last used <time dateTime="2026-10-02T12:30:00.000Z">2026-10-02 · 12:30 PM UTC</time>');
    expect(html).toContain("Never used");
    expect(html.match(/>Revoke<\/button>/g)).toHaveLength(2);
    expect(html).not.toContain("OAuth connection••••");
    expect(html).not.toContain("mlg_mcp_");
  });

  it("documents both tools, one combined connection approval and the existing REST fallback", async () => {
    const html = renderToStaticMarkup(await DevelopersPage());
    for (const value of [MCP_URL, "report_action", "read_timeline", "actions:write", "actions:read", "nextCursor", "/api/actions"]) expect(html).toContain(value);
    expect(html.indexOf("Approve the MCP connection")).toBeGreaterThan(-1);
    expect(html.indexOf("Approve the MCP connection")).toBeLessThan(html.indexOf('id="api-key"'));
    expect(html).toContain("self-hosted instance, scripts and cron, or a client without MCP");
    expect(html).not.toContain("<details id=\"api-key\" open");
    expect(html).toContain("including other agents");
    expect(html).toContain("standard connection approval");
    expect(html).toContain("Older limited connections keep their approved scopes");
    expect(html).toContain('href="/agents">My agents');
  });
});
