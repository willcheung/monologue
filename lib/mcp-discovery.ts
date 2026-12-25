import { ACTION_READ_SCOPE, ACTION_WRITE_SCOPE } from "./agent-scopes";
import { PUBLIC_SITE_URL } from "./distribution-content";
import { MCP_TOOL_NAMES } from "./mcp-tools";
import { MCP_URL } from "./setup-prompt";

export const MCP_DISCOVERY_SCOPES = [ACTION_READ_SCOPE, ACTION_WRITE_SCOPE] as const;

export function buildMcpDiscoveryDocument() {
  return {
    name: "Monologue Agent Feed",
    description: "Self-reported private feed of actions connected AI agents took. Reports are not independently verified.",
    mcpUrl: MCP_URL,
    transport: "streamable-http",
    oauthProtectedResource: `${PUBLIC_SITE_URL}/.well-known/oauth-protected-resource`,
    oauthAuthorizationServer: `${PUBLIC_SITE_URL}/.well-known/oauth-authorization-server`,
    scopes: [...MCP_DISCOVERY_SCOPES],
    tools: [...MCP_TOOL_NAMES],
    docs: `${PUBLIC_SITE_URL}/developers`,
    skill: `${PUBLIC_SITE_URL}/agent-setup/SKILL.md`,
  };
}
