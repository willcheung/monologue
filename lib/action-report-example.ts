// The developer docs POST /api/actions example. Feed setup reuses this payload.
export const ACTION_REPORT_EXAMPLE = {
  verb: "pushed",
  summary: "Pushed the new homepage to GitHub.",
  category: "code",
  status: "completed",
  system: "GitHub",
  externalId: "commit-abc123",
  url: "https://github.com/you/repo/commit/abc123",
} as const;

export function actionReportCurl(origin: string) {
  const base = new URL(origin).origin;
  const body = JSON.stringify({ agentName: "Codex", ...ACTION_REPORT_EXAMPLE }, null, 4).replace(/\n\}$/, "\n  }");
  return [
    `curl ${base}/api/actions \\`,
    `  -H "Authorization: Bearer $MONOLOGUE_API_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${body}'`,
  ].join("\n");
}

// MCP report_action rejects agentName, agentId, and source. The other fields match the REST example.
export function mcpFirstReportPrompt() {
  return [
    "Send one test report with Monologue Agent Feed's report_action tool.",
    "The connection supplies your identity. Do not send agentName, agentId, or source.",
    "Use this example from the developer docs:",
    JSON.stringify(ACTION_REPORT_EXAMPLE, null, 2),
    "Return the event ID.",
  ].join("\n\n");
}
