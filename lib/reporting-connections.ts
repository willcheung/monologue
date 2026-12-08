const OAUTH_PREFIX = "OAuth connection";
const WRITE_SCOPE = "actions:write";

export type ReportingConnection = { name: string; kind: "rest" | "mcp" };

export type ReportingKey = {
  name: string;
  prefix: string;
  scopes: string;
  revokedAt: Date | null;
  createdAt: Date;
  agent: { name: string; displayName: string | null } | null;
  oauthCodes: { consumedAt: Date | null }[];
  oauthTokens: { rotatedAt: Date | null; refreshExpiresAt: Date }[];
};

export function connectionName(key: Pick<ReportingKey, "name" | "prefix" | "agent">) {
  const display = key.agent?.displayName?.trim();
  if (display) return display;
  const agentName = key.agent?.name.trim();
  if (agentName) return agentName;
  const name = key.name.trim();
  if (name) return name;
  return key.prefix === OAUTH_PREFIX ? "MCP connection" : "API key";
}

function canReport(scopes: string) {
  return scopes.split(/\s+/).includes(WRITE_SCOPE);
}

// A created OAuth grant is not a connection until the agent exchanges the code and holds a live token.
function oauthConnected(key: ReportingKey, now: Date) {
  const exchanged = key.oauthCodes.some(code => code.consumedAt);
  const live = key.oauthTokens.some(token => !token.rotatedAt && token.refreshExpiresAt > now);
  return exchanged && live;
}

export function selectReportingConnections(keys: ReportingKey[], now = new Date()): ReportingConnection[] {
  const live = keys
    .filter(key => !key.revokedAt && canReport(key.scopes) && (key.prefix === OAUTH_PREFIX ? oauthConnected(key, now) : true))
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
  const connections: ReportingConnection[] = [];
  for (const key of live) {
    const name = connectionName(key);
    const kind = key.prefix === OAUTH_PREFIX ? "mcp" as const : "rest" as const;
    const existing = connections.find(connection => connection.name === name);
    if (existing) {
      if (kind === "rest") existing.kind = "rest";
      continue;
    }
    connections.push({ name, kind });
  }
  return connections;
}

export function firstReportTrigger(connections: Pick<ReportingConnection, "kind">[]) {
  return connections.some(connection => connection.kind === "rest") ? "rest" as const : "mcp" as const;
}

export function connectedNamesSentence(names: string[]) {
  const unique = [...new Set(names.map(name => name.trim()).filter(Boolean))];
  const subject = unique.length === 0 ? "Your agent"
    : unique.length === 1 ? unique[0]
    : unique.length === 2 ? `${unique[0]} and ${unique[1]}`
    : unique.length === 3 ? `${unique[0]}, ${unique[1]}, and ${unique[2]}`
    : `${unique.slice(0, 3).join(", ")}, and ${unique.length - 3} more`;
  return `${subject} ${unique.length <= 1 ? "is" : "are"} connected. Nothing has been reported yet.`;
}
