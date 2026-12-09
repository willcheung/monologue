import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { agentSetup, AGENT_IDS, setupOrigin } from "@/lib/agent-onboarding";
import { buildSetupPrompt } from "@/lib/setup-prompt";
import { AgentSetupChooser } from "@/components/agent-setup-chooser";

const instanceUrl = "https://example.test";
const mcpUrl = `${instanceUrl}/mcp`;
describe("client-specific onboarding", () => {
  it("keeps every selected client on the intended instance and workspace", () => {
    const basePrompt = buildSetupPrompt({ origin: instanceUrl, workspace: { id: "fixture-team", name: "Studio team" } });
    for (const id of AGENT_IDS) {
      const setup = agentSetup(id, { instanceUrl, mcpUrl, basePrompt });
      expect(setup.prompt).toContain(basePrompt);
      expect(setup.prompt).toContain(instanceUrl);
      expect(setup.prompt).toContain("Do not overwrite unrelated client settings");
      expect(setup.prompt).toContain("Do not invent a test action");
      expect(setup.prompt).not.toContain("Production release test");
      expect(setup.prompt).not.toContain("https://www.monologue.events/mcp");
      expect(setup.prompt).not.toMatch(/mlg_live_|Bearer [A-Za-z0-9_-]{12}/);
    }
  });
  it("uses native client commands and preserves standard scope approval", () => {
    const claude = agentSetup("claude-code", { instanceUrl, mcpUrl });
    expect(claude.commands[0]).toContain("--scope user");
    expect(claude.commands[1]).toBe("claude mcp login monologue");
    const codex = agentSetup("codex", { instanceUrl, mcpUrl });
    expect(codex.commands[0]).toContain("codex mcp add");
    expect(codex.commands[1]).toContain("--scopes actions:read,actions:write");
    expect(codex.prompt).toContain("never silently broaden");
    for (const setup of [claude, codex]) {
      expect(setup.prompt).toContain("--global --yes");
      expect(setup.prompt).toContain("across projects");
    }
    expect(claude.prompt).toContain("Do not retry it in a non-interactive tool");
    const grokBuild = agentSetup("cursor", { instanceUrl, mcpUrl });
    expect(grokBuild.prompt).toContain("Set up Monologue Agent Feed for Grok Build (formerly Cursor).");
    expect(grokBuild.prompt).toContain("~/.cursor/mcp.json");
    expect(grokBuild.prompt).toContain("--agent cursor");
    expect(JSON.parse(grokBuild.commands[0])).toEqual({ mcpServers: { monologue: { url: mcpUrl } } });
  });
  it("uses Grok Bot’s native connector and persists the complete Monologue skill for a fresh chat", () => {
    const setup = agentSetup("grok-bot", { instanceUrl, mcpUrl });
    expect(setup.commands).toEqual([]);
    expect(setup.prompt).toContain("Connect apps → Add a custom connector → Remote HTTPS");
    expect(setup.prompt).toContain(`${instanceUrl}/agent-setup/SKILL.md`);
    expect(setup.prompt).toContain("save the complete instructions as a shared private skill named monologue-feed");
    expect(setup.prompt).toContain("If a skill named monologue is already installed");
    expect(setup.prompt).toContain("Private skills");
    expect(setup.prompt).toContain("Add another account");
    expect(setup.prompt).toContain("including Bots I delegate to");
    expect(setup.prompt).toContain("Save this handoff rule in your own instructions and pass it to Bots that create or delegate to other Bots");
    expect(setup.prompt).toContain("When you create a Bot, or before your first handoff to an existing Bot, set up Monologue Agent Feed");
    expect(setup.prompt).toContain("using the existing approved connector account in its own chat");
    expect(setup.prompt).toContain("tell me which Bot needs it under Connect apps → Private skills");
    expect(setup.prompt).toContain("The Bot that performs the action reports it once");
    expect(setup.prompt).toContain("fresh chat");
    expect(setup.prompt).not.toContain("npx skills");
    const html = renderToStaticMarkup(<AgentSetupChooser instanceUrl={instanceUrl} mcpUrl={mcpUrl} initialAgent="grok-bot" />);
    expect(html).toContain('aria-label="Connect Grok Bot"');
    expect(html).toContain("/agents/grok-bot.png");
  });
  it("defaults Muse and OpenClaw to MCP and keeps an API key for clients without it", () => {
    const muse = agentSetup("muse", { instanceUrl, mcpUrl });
    expect(muse.prompt).toContain("Connect with OAuth MCP using this agent's documented connection settings");
    expect(muse.prompt).toContain("If this client has no MCP support, use the secure API-key approval flow");
    expect(muse.prompt).toContain(mcpUrl);
    expect(muse.note).toContain("Connect over MCP when Muse offers a connector");
    const openclaw = agentSetup("openclaw", { instanceUrl, mcpUrl });
    expect(openclaw.commands.join("\n")).toContain("openclaw mcp login monologue");
    expect(openclaw.note).toContain("Connect over MCP");
    expect(openclaw.note).toContain("If that runtime has no MCP, use an API key");
  });
  it("explains the Grok Bot HTTPS requirement without exposing a local MCP endpoint", () => {
    const local = "http://localhost:3000";
    const setup = agentSetup("grok-bot", { instanceUrl: local, mcpUrl: `${local}/mcp` });
    expect(setup.prompt).toContain("Grok Bot needs an HTTPS Monologue Agent Feed instance with MCP enabled");
    expect(setup.prompt).not.toContain(`${local}/mcp`);
  });
  it("does not offer hosted MCP or connector actions for an API-only instance", () => {
    for (const id of AGENT_IDS) {
      const setup = agentSetup(id, { instanceUrl });
      expect(setup.commands).toEqual([]);
      expect(setup.prompt).toContain("MCP is not enabled for this instance");
      expect(setup.prompt).not.toContain("example.test/mcp");
      const html = renderToStaticMarkup(<AgentSetupChooser instanceUrl={instanceUrl} initialAgent={id} />);
      expect(html).not.toContain("https://claude.ai/customize");
      expect(html).not.toContain("https://chatgpt.com/plugins");
    }
  });
  it("rejects unsafe origins and cross-instance endpoints before generating commands", () => {
    for (const value of ["https://user:secret@example.test", "https://example.test/path", "https://example.test/?key=secret", "http://public.example.test"]) expect(() => setupOrigin(value)).toThrow();
    expect(() => agentSetup("codex", { instanceUrl, mcpUrl: "https://another.test/mcp" })).toThrow();
  });
  it("defaults to Claude Code without generic copy or false connected claims", () => {
    const html = renderToStaticMarkup(<AgentSetupChooser instanceUrl={instanceUrl} mcpUrl={mcpUrl} />);
    expect(html).toContain("Choose your agent");
    for (const name of ["Claude Code", "Codex", "Grok Build (formerly Cursor)", "Grok Bot"]) {
      expect(html).toContain(`<span>${name}</span>`);
    }
    expect(html.match(/aria-pressed=/g)).toHaveLength(AGENT_IDS.length);
    expect(html).not.toContain('value="claude"');
    expect(html).not.toContain('value="chatgpt"');
    expect(html).not.toContain("Copy setup prompt");
    expect(html).not.toContain("Connected successfully");
    expect(html).toContain("Copy setup instructions");
    expect(html).toContain("Connect over MCP for Claude Code");
    expect(html).toContain(`${instanceUrl}/agent-setup/SKILL.md`);
  });
  it("selects the matching guide and explains persistence without a fake ready state", () => {
    const html = renderToStaticMarkup(<AgentSetupChooser instanceUrl={instanceUrl} mcpUrl={mcpUrl} initialAgent="openclaw" />);
    expect(html).toContain("Connect over MCP for OpenClaw");
    expect(html).toContain("Use the agent profile");
    expect(html).toContain("Confirm it’s ready");
    expect(html).not.toContain("Connected successfully");
  });
});
