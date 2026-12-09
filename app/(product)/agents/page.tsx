import { billingEnabled } from "@/lib/billing-config";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AgentCard } from "@/components/agent-card";
import { DeleteAgentButton } from "@/components/delete-agent-button";
import { AgentConnections, type AgentConnectionRecord } from "@/components/agent-connections";
import { Header } from "@/components/header";
import { canDeleteAgent, canRenameAgent, listAgentSummaries } from "@/lib/agents";
import { AgentConnectControl } from "@/components/agent-connect-control";
import { ApiKeyAside } from "@/components/api-key-aside";
import { manageableApiKeysWhere } from "@/lib/api-keys";
import { db } from "@/lib/db";
import { getSetupContext } from "@/lib/setup-context";
import { isCloudMode } from "@/lib/runtime";
import { getWorkspaceContext } from "@/lib/workspace";


export const dynamic = "force-dynamic";

export default async function AgentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  let context = await getWorkspaceContext();
  if (!context) redirect("/sign-in?next=%2Fagents");
  if (typeof params.workspaceId === "string" && params.workspaceId !== context.workspace.id) {
    context = await getWorkspaceContext(params.workspaceId);
    if (!context) notFound();
  }
  const workspaceId = context.workspace.id;
  const [agents, connections] = await Promise.all([
    listAgentSummaries(workspaceId),
    context.user ? db.apiKey.findMany({
      where: {
        ...manageableApiKeysWhere({ ...context, user: context.user }),
        OR: [{ agentId: null }, { agent: { deletedAt: null } }],
      },
      select: { id: true, agentId: true, name: true, prefix: true, scopes: true, createdAt: true, lastUsedAt: true, revokedAt: true },
      orderBy: { createdAt: "desc" },
    }) : [],
  ]);
  const agentsById = new Map(agents.map(agent => [agent.id, agent]));
  const locked = agents.filter(agent => agent.feedAccess === "locked").length;
  const connectionsByAgent = new Map<string, AgentConnectionRecord[]>();
  const unlinkedConnections: AgentConnectionRecord[] = [];
  for (const connection of connections) {
    const { agentId, ...record } = connection;
    if (billingEnabled() && (!agentId || agentsById.get(agentId)?.feedAccess === "locked")) record.lastUsedAt = null;
    if (agentId && agentsById.has(agentId)) {
      const agentConnections = connectionsByAgent.get(agentId) ?? [];
      agentConnections.push(record);
      connectionsByAgent.set(agentId, agentConnections);
    } else {
      unlinkedConnections.push(record);
    }
  }
  const setup = agents.length === 0 ? await getSetupContext(context) : null;
  const actionCount = agents.reduce((total, agent) => total + agent.actionCount, 0);
  const systems = new Set(agents.flatMap((agent) => agent.systems)).size;
  const addAgentHref = isCloudMode() ? `/settings/keys?workspaceId=${encodeURIComponent(workspaceId)}` : "/welcome";

  return <>
    <Header product signedIn={Boolean(context.user)} workspaceContext={context} />
    <main className="crew-shell workspace-agents-shell">
      <section className="crew-intro">
        <span className="kicker">{context.workspace.kind === "personal" ? "Personal" : context.workspace.name}</span>
        <div className="crew-title-row"><div><h1 id="my-agents-heading" tabIndex={-1}>My agents.</h1><p>{context.workspace.kind === "shared" ? "Your team’s agents and their track records in this workspace." : "Your agents and their track records in this workspace."}</p></div><Link className="secondary-button crew-add" href={addAgentHref}>Add agent</Link></div>
        <div className="crew-totals"><span><strong>{agents.length}</strong> {agents.length === 1 ? "agent" : "agents"}</span><span><strong>{actionCount}</strong> {actionCount === 1 ? "action" : "actions"}</span><span><strong>{systems}</strong> {systems === 1 ? "system" : "systems"}</span></div>
      </section>
      {locked > 0 && <aside className="billing-panel"><p>{locked} {locked === 1 ? "agent has a locked feed" : "agents have locked feeds"}. Reports are saved.</p>
        {context.role === "owner" ? <Link href="/settings/subscription">Review upgrade</Link> : <p>The workspace owner can unlock these feeds.</p>}
      </aside>}
      {agents.length > 0
        ? <section aria-label="Workspace agents"><div className="agent-grid">{agents.map(agent => {
          const agentConnections = connectionsByAgent.get(agent.id);
          return <AgentCard key={agent.id} agent={agent} editable={canRenameAgent(context.workspace, agent.connectedByUserId, context.user?.id ?? null)}>
            {agentConnections && <AgentConnections connections={agentConnections} workspaceId={workspaceId} />}
            {canDeleteAgent(context.workspace, agent.connectedByUserId, context.user?.id ?? null) &&
              <DeleteAgentButton agentId={agent.id} workspaceId={workspaceId} name={agent.name} />}
          </AgentCard>;
        })}</div></section>
        : <section className="crew-empty"><h2>Your crew is waiting.</h2><p>{setup?.mcpAvailable ? "No agents in this workspace yet. Connect over MCP to start a track record." : "No agents in this workspace yet. Connect one to start its track record."}</p>{setup && <AgentConnectControl instanceUrl={setup.origin} mcpUrl={setup.mcpAvailable ? setup.mcpUrl : undefined} basePrompt={setup.prompt} />}{setup?.mcpAvailable && <ApiKeyAside />}</section>}
      {unlinkedConnections.length > 0 && <AgentConnections key={workspaceId} connections={unlinkedConnections} workspaceId={workspaceId} unlinked />}
    </main>
  </>;
}
