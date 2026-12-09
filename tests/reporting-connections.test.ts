import { describe, expect, it } from "vitest";
import { ACTION_REPORT_EXAMPLE, actionReportCurl, mcpFirstReportPrompt } from "@/lib/action-report-example";
import { apiKeyOnlyConnection, connectedNamesSentence, selectReportingConnections, type ReportingKey } from "@/lib/reporting-connections";

const now = new Date("2026-12-08T12:00:00Z");
const future = new Date("2026-12-09T12:00:00Z");
const past = new Date("2026-12-07T12:00:00Z");

function key(overrides: Partial<ReportingKey> & Pick<ReportingKey, "name" | "prefix" | "createdAt">): ReportingKey {
  return {
    scopes: "actions:write actions:read",
    revokedAt: null,
    agent: null,
    oauthCodes: [],
    oauthTokens: [],
    ...overrides,
  };
}

describe("reporting connections", () => {
  it("ignores revoked, read-only, pending, and expired grants", () => {
    const connections = selectReportingConnections([
      key({ name: "Revoked", prefix: "fixture", createdAt: future, revokedAt: now }),
      key({ name: "Reader", prefix: "fixture", createdAt: future, scopes: "actions:read" }),
      key({ name: "Pending MCP", prefix: "OAuth connection", createdAt: future, oauthCodes: [{ consumedAt: null }], oauthTokens: [] }),
      key({ name: "Expired MCP", prefix: "OAuth connection", createdAt: future, oauthCodes: [{ consumedAt: now }], oauthTokens: [{ rotatedAt: null, refreshExpiresAt: past }] }),
      key({ name: "Rotated MCP", prefix: "OAuth connection", createdAt: future, oauthCodes: [{ consumedAt: now }], oauthTokens: [{ rotatedAt: now, refreshExpiresAt: future }] }),
    ], now);
    expect(connections).toEqual([]);
  });

  it("names a live API key and a connected MCP grant, preferring the display name", () => {
    const connections = selectReportingConnections([
      key({ name: "Older", prefix: "fixture-prefix", createdAt: past, agent: { name: "Fixture scout", displayName: "Scout" } }),
      key({ name: "Claude Code", prefix: "OAuth connection", createdAt: future, agent: { name: "Claude Code", displayName: null }, oauthCodes: [{ consumedAt: now }], oauthTokens: [{ rotatedAt: null, refreshExpiresAt: future }] }),
      key({ name: "", prefix: "OAuth connection", createdAt: now, oauthCodes: [{ consumedAt: now }], oauthTokens: [{ rotatedAt: null, refreshExpiresAt: future }] }),
    ], now);
    expect(connections).toEqual([
      { name: "Claude Code", kind: "mcp" },
      { name: "MCP connection", kind: "mcp" },
      { name: "Scout", kind: "rest" },
    ]);
    expect(apiKeyOnlyConnection(connections)).toBe(false);
    expect(connectedNamesSentence(connections.map(connection => connection.name))).toBe("Claude Code, MCP connection, and Scout are connected. Nothing has been reported yet.");
  });

  it("keeps one name when an agent has both an MCP grant and an API key", () => {
    const connections = selectReportingConnections([
      key({ name: "Scout", prefix: "OAuth connection", createdAt: future, oauthCodes: [{ consumedAt: now }], oauthTokens: [{ rotatedAt: null, refreshExpiresAt: future }] }),
      key({ name: "Scout", prefix: "fixture", createdAt: past }),
    ], now);
    expect(connections).toEqual([{ name: "Scout", kind: "mcp" }]);
    expect(apiKeyOnlyConnection(connections)).toBe(false);
    expect(connectedNamesSentence(["Scout"])).toBe("Scout is connected. Nothing has been reported yet.");
    expect(connectedNamesSentence(["Scout", "Claude Code"])).toBe("Scout and Claude Code are connected. Nothing has been reported yet.");
    expect(connectedNamesSentence(["A", "B", "C", "D", "E"])).toBe("A, B, C, and 2 more are connected. Nothing has been reported yet.");
  });

  it("uses only the MCP prompt when every live connection is OAuth", () => {
    const connections = selectReportingConnections([
      key({ name: "Claude Code", prefix: "OAuth connection", createdAt: now, oauthCodes: [{ consumedAt: now }], oauthTokens: [{ rotatedAt: null, refreshExpiresAt: future }] }),
    ], now);
    expect(apiKeyOnlyConnection(connections)).toBe(false);
    expect(apiKeyOnlyConnection([{ name: "Scout", kind: "rest" }])).toBe(true);
  });
});

describe("first-report example", () => {
  it("reuses the developer docs REST body and omits agent identity from the MCP prompt", () => {
    const curl = actionReportCurl("https://preview.example.test/ignored");
    expect(curl).toContain("curl https://preview.example.test/api/actions");
    expect(curl).toContain("Authorization: Bearer $MONOLOGUE_API_KEY");
    expect(curl).toContain('"agentName": "Codex"');
    for (const value of Object.values(ACTION_REPORT_EXAMPLE)) expect(curl).toContain(value);
    const prompt = mcpFirstReportPrompt();
    expect(prompt).toContain("report_action");
    expect(prompt).toContain("Do not send agentName, agentId, or source.");
    expect(prompt).not.toContain('"agentName"');
    expect(prompt).not.toContain("$MONOLOGUE_API_KEY");
    for (const value of Object.values(ACTION_REPORT_EXAMPLE)) expect(prompt).toContain(value);
  });
});
