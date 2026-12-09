import Link from "next/link";
import { workspaceFeedAccess } from "@/lib/billing-access";
import { notFound, redirect } from "next/navigation";
import { ActionDetail } from "@/components/action-detail";
import { ScrollingFeed } from "@/components/scrolling-feed";
import { Filters } from "@/components/filters";
import { Header } from "@/components/header";
import { AgentConnectControl } from "@/components/agent-connect-control";
import { ApiKeyAside } from "@/components/api-key-aside";
import { FeedWaiting } from "@/components/feed-waiting";
import { listReportingConnections } from "@/lib/feed-readiness";
import { apiKeyOnlyConnection } from "@/lib/reporting-connections";
import { getSetupContext } from "@/lib/setup-context";
import { feedFilterKeys, feedFilters, listFeedPage } from "@/lib/feed-page";
import { actionAgent, withAgentName } from "@/lib/agent-names";
import { db } from "@/lib/db";
import { getWorkspaceContext } from "@/lib/workspace";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function single(value: string | string[] | undefined) { return Array.isArray(value) ? value[0] : value; }

export default async function FeedPage({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const requestedWorkspaceId = single(raw.workspaceId);
  const context = await getWorkspaceContext(requestedWorkspaceId);
  if (!context) {
    if (requestedWorkspaceId && await getWorkspaceContext()) notFound();
    redirect("/sign-in");
  }
  const workspaceId = context.workspace.id;
  if (single(raw.briefing) === "weekly") redirect(`/recap?workspaceId=${encodeURIComponent(workspaceId)}&briefing=weekly`);
  const params = Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, single(value)])) as Record<string, string | undefined>;
  const cleanParams = new URLSearchParams();
  for (const key of ["workspaceId", ...feedFilterKeys]) {
    const value = params[key];
    if (value) cleanParams.set(key, value);
  }
  const queryString = cleanParams.toString();
  const filters = feedFilters(cleanParams);
  const [page, access] = await Promise.all([listFeedPage(workspaceId, filters), workspaceFeedAccess(workspaceId)]);
  const detail = params.action ? await db.action.findFirst({ where: { ...access.where, id: params.action }, include: { agent: actionAgent } }) : null;
  const unfilteredEmpty = !access.locked && page.actions.length === 0 && Object.keys(filters).length === 0;
  const [setup, reporting] = unfilteredEmpty
    ? await Promise.all([getSetupContext(context), listReportingConnections(workspaceId)])
    : [null, [] as Awaited<ReturnType<typeof listReportingConnections>>];

  return <>
    <Header product signedIn={Boolean(context.user)} workspaceContext={context} />
    <main className="page-shell">
      <section className="intro"><span className="kicker">What changed?</span><h1>The things your <span className="intro-ending">agents <em>did.</em></span></h1><p>A running record of what they changed on your behalf.</p></section>
      <Filters key={JSON.stringify([workspaceId, queryString])} params={params} workspaceId={workspaceId} />
      <ScrollingFeed key={JSON.stringify([workspaceId, queryString, page.nextCursor, page.actions[0]?.id])} initialPage={page} workspaceId={workspaceId} queryString={queryString} />
      {page.actions.length === 0 && <section className="feed" aria-label="Agent actions">{setup && reporting.length > 0
        ? <FeedWaiting names={reporting.map(connection => connection.name)} apiKeyOnly={apiKeyOnlyConnection(reporting)} origin={setup.origin} workspaceId={workspaceId} />
        : <div className="empty">
          <h2>{access.locked ? "Workspace activity is locked" : setup ? "Connect an agent" : "No matching actions"}</h2>
          {access.locked && (context.role === "owner" ? <Link href="/settings/subscription">Review upgrade</Link> : <p>The workspace owner can unlock this activity.</p>)}
          {setup?.mcpAvailable && <p>Connect over MCP, then approve your feed.</p>}
          {setup && <AgentConnectControl instanceUrl={setup.origin} mcpUrl={setup.mcpAvailable ? setup.mcpUrl : undefined} basePrompt={setup.prompt} />}
          {setup?.mcpAvailable && <ApiKeyAside />}
        </div>}</section>}
    </main>
    {detail && <ActionDetail action={withAgentName(detail)} closeHref={queryString ? `/feed?${queryString}` : "/feed"} />}
  </>;
}
