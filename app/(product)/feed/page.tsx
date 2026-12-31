import Link from "next/link";
import { workspaceFeedAccess } from "@/lib/billing-access";
import { redirect } from "next/navigation";
import { ActionDetail } from "@/components/action-detail";
import { ScrollingFeed } from "@/components/scrolling-feed";
import { Filters } from "@/components/filters";
import { Header } from "@/components/header";
import { AgentSetupPanel } from "@/components/agent-setup-panel";
import { ApiKeyAside } from "@/components/api-key-aside";
import { FeedArrival } from "@/components/feed-arrival";
import { FeedWaiting } from "@/components/feed-waiting";
import { listReportingConnections } from "@/lib/feed-readiness";
import { apiKeyOnlyConnection } from "@/lib/reporting-connections";
import { getSetupContext } from "@/lib/setup-context";
import { listFeedPage } from "@/lib/feed-page";
import { feedFilters, feedHref, feedQuery } from "@/lib/feed-query";
import { loadMorningBrief, workspaceHasVisibleActivity } from "@/lib/morning-brief";
import { MorningBriefPanel } from "@/components/morning-brief";
import { TimelineTarget } from "@/components/timeline-target";
import { detailFields } from "@/lib/timeline";
import { actionAgentWithBotIdentity, withFeedAgentName } from "@/lib/agent-names";
import { db } from "@/lib/db";
import { requireWorkspacePage } from "@/lib/workspace-page";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function single(value: string | string[] | undefined) { return Array.isArray(value) ? value[0] : value; }

export default async function FeedPage({ searchParams }: { searchParams: SearchParams }) {
  const raw = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) params.set(key, single(value) ?? "");
  const filters = feedFilters(params);
  const actionId = single(raw.action);
  const weekly = single(raw.briefing) === "weekly";
  const context = await requireWorkspacePage("/feed", raw.workspaceId, weekly
    ? { briefing: "weekly" } : { ...filters, action: actionId });
  const workspaceId = context.workspace.id;
  if (weekly) redirect(`/recap?workspaceId=${encodeURIComponent(workspaceId)}&briefing=weekly#agent-recap`);
  const queryString = feedQuery(workspaceId, filters).toString();
  const access = await workspaceFeedAccess(workspaceId);
  const [page, detail] = await Promise.all([
    listFeedPage(workspaceId, filters, access),
    actionId ? db.action.findFirst({
      where: { ...access.where, id: actionId }, select: { ...detailFields, agent: actionAgentWithBotIdentity },
    }) : null,
  ]);
  const unfilteredEmpty = !access.locked && page.actions.length === 0 && Object.keys(filters).length === 0;
  const [setup, reporting] = unfilteredEmpty
    ? await Promise.all([getSetupContext(context), listReportingConnections(workspaceId)])
    : [null, [] as Awaited<ReturnType<typeof listReportingConnections>>];
  const brandNewEmpty = unfilteredEmpty && reporting.length === 0;
  const showBrief = !unfilteredEmpty && (page.actions.length > 0 || await workspaceHasVisibleActivity(access));
  const brief = showBrief ? await loadMorningBrief(workspaceId, access) : null;

  return <>
    <Header product signedIn={Boolean(context.user)} workspaceContext={context} />
    <main className="page-shell workspace-feed">
      <section className="intro">
        <h1>What <em>changed?</em></h1>
        {filters.status === "attention" && <p>Open failed and pending reports that still need a decision.</p>}
        {actionId && !detail && <p role="status">This receipt is unavailable in this workspace. <Link href={`/feed?${queryString}`} replace>Dismiss</Link></p>}
      </section>
      {brief && <MorningBriefPanel key={workspaceId} initialBrief={brief} workspaceId={workspaceId} queryString={queryString} />}
      <TimelineTarget queryString={queryString}>
        {!brandNewEmpty && <Filters key={queryString} params={filters} workspaceId={workspaceId}
          selectedAgent={filters.agentId && page.actions.length
            ? [page.actions[0].agentName, page.actions[0].reportedByUser?.name].filter(Boolean).join(" · ")
            : undefined} />}
        <ScrollingFeed key={JSON.stringify([workspaceId, queryString, page.nextCursor, page.actions[0]?.id])} initialPage={page} workspaceId={workspaceId} queryString={queryString} />
        {page.actions.length === 0 && <section className="feed" aria-label="Agent actions">{setup && reporting.length > 0
          ? <FeedWaiting names={reporting.map(connection => connection.name)} apiKeyOnly={apiKeyOnlyConnection(reporting)} origin={setup.origin} workspaceId={workspaceId} />
          : <div className="empty">
            <h2>{access.locked ? "Workspace activity is locked" : setup ? "Connect an agent" : "No matching actions"}</h2>
            {!access.locked && !setup && <p>Try a different search or <Link href={feedHref(workspaceId)}>show all actions</Link>.</p>}
            {access.locked && (context.role === "owner" ? <Link href="/settings/subscription">Review upgrade</Link> : <p>The workspace owner can unlock this activity.</p>)}
            {setup?.mcpAvailable && <p>Connect over MCP, then approve your feed.</p>}
            {setup && <AgentSetupPanel setup={setup} />}
            {setup?.mcpAvailable && <ApiKeyAside />}
            {brandNewEmpty && <FeedArrival workspaceId={workspaceId} />}
          </div>}</section>}
      </TimelineTarget>
    </main>
    {detail && <ActionDetail action={withFeedAgentName(detail, filters.grokBotName)} workspaceId={workspaceId} closeHref={`/feed?${queryString}`} />}
  </>;
}
