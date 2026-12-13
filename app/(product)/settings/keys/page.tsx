import { billingEnabled } from "@/lib/billing-config";
import { redirect } from "next/navigation";
import { AgentSetupForm } from "@/components/agent-setup-form";
import { Header } from "@/components/header";
import { isCloudMode } from "@/lib/runtime";
import { requireWorkspacePage } from "@/lib/workspace-page";
import { mcpEnabled, mcpIssuer } from "@/lib/mcp-oauth";
import { workspaceSetupPrompt } from "@/lib/setup-prompt";

export const dynamic = "force-dynamic";

export default async function AgentKeysPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isCloudMode()) redirect("/welcome");
  const params = await searchParams;
  const context = await requireWorkspacePage("/settings/keys", params.workspaceId);
  const workspaceName = context.workspace.kind === "personal" ? "Personal" : context.workspace.name;
  const mcp = mcpEnabled();
  const setupPrompt = workspaceSetupPrompt({ origin: mcpIssuer(), workspace: { id: context.workspace.id, name: workspaceName }, mcpEnabled: mcp });
  return <><Header product signedIn workspaceContext={context} /><main className="settings-shell"><span className="kicker">{workspaceName}</span><h1>Add an agent.</h1><p className="setup-lede">{mcp ? <>Connect over MCP to <strong>{workspaceName}</strong>. Choose this workspace when you approve.</> : <>Connect your agent to <strong>{workspaceName}</strong>. Choose this workspace when you approve.</>}</p>{billingEnabled() && <p className="workspace-feature-note">Connected agents can send reports even when their feed is locked. Monologue saves those reports.</p>}<AgentSetupForm key={context.workspace.id} workspaceId={context.workspace.id} instanceUrl={mcpIssuer()} mcpUrl={mcp ? `${mcpIssuer()}/mcp` : undefined} setupPrompt={setupPrompt} /></main></>;
}
