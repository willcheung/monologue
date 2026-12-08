import { notFound, redirect } from "next/navigation";
import { AgentSetupForm } from "@/components/agent-setup-form";
import { Header } from "@/components/header";
import { isCloudMode } from "@/lib/runtime";
import { getWorkspaceContext } from "@/lib/workspace";
import { mcpEnabled, mcpIssuer } from "@/lib/mcp-oauth";
import { workspaceSetupPrompt } from "@/lib/setup-prompt";

export const dynamic = "force-dynamic";

export default async function AgentKeysPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!isCloudMode()) redirect("/welcome");
  const params = await searchParams;
  let context = await getWorkspaceContext();
  if (!context) redirect("/sign-in?next=%2Fsettings%2Fkeys");
  if (typeof params.workspaceId === "string" && params.workspaceId !== context.workspace.id) {
    context = await getWorkspaceContext(params.workspaceId);
    if (!context) notFound();
  }
  const workspaceName = context.workspace.kind === "personal" ? "Personal" : context.workspace.name;
  const setupPrompt = workspaceSetupPrompt({ origin: mcpIssuer(), workspace: { id: context.workspace.id, name: workspaceName }, mcpEnabled: mcpEnabled() });
  return <><Header product signedIn workspaceContext={context} /><main className="settings-shell"><span className="kicker">{workspaceName}</span><h1>Add an agent.</h1><p className="setup-lede">Connect your agent to <strong>{workspaceName}</strong>. Choose this workspace when you approve.</p><AgentSetupForm key={context.workspace.id} workspaceId={context.workspace.id} instanceUrl={mcpIssuer()} mcpUrl={mcpEnabled() ? `${mcpIssuer()}/mcp` : undefined} setupPrompt={setupPrompt} /></main></>;
}
