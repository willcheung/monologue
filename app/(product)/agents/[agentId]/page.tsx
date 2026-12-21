import { pageFeedAccess } from "@/lib/billing-access";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { ActionDetail } from "@/components/action-detail";
import { AgentAvatar } from "@/components/agent-avatar";
import { FeedTimeline } from "@/components/feed-timeline";
import { Header } from "@/components/header";
import { WorkspaceActivityButton } from "@/components/workspace-activity-button";
import { StaticShareCard, type ShareCardData } from "@/components/static-share-card";
import { AgentScheduleForm } from "@/components/agent-schedule-form";
import { getAccessibleAgentWorkspaceId, getAgentProfile } from "@/lib/agents";
import { workspaceWatchTimeZone } from "@/lib/morning-brief";
import { categoryPresentation } from "@/lib/constants";
import { db } from "@/lib/db";
import { getWorkspaceContext } from "@/lib/workspace";
import { requireWorkspacePage } from "@/lib/workspace-page";
import { detailFields } from "@/lib/timeline";

export const dynamic = "force-dynamic";

type Params = Promise<{ agentId: string }>;
type SearchParams = Promise<{ action?: string | string[] }>;

function dateLabel(value: Date | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-US", { month:"short", day:"numeric", year:"numeric" }).format(value);
}

export default async function AgentProfilePage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ agentId }, rawSearch] = await Promise.all([params, searchParams]);
  const actionId = Array.isArray(rawSearch.action) ? rawSearch.action[0] : rawSearch.action;
  const basePath = `/agents/${encodeURIComponent(agentId)}` as const;
  let context = await requireWorkspacePage(basePath, undefined, { action: actionId });
  if (context.user) {
    const workspaceId = await getAccessibleAgentWorkspaceId(context.user.id, agentId);
    if (!workspaceId) notFound();
    if (workspaceId !== context.workspace.id) {
      const selected = await getWorkspaceContext(workspaceId);
      if (!selected) notFound();
      context = selected;
    }
  }
  const access = await pageFeedAccess(context.workspace.id);
  const agent = access.accessFor(agentId) === "locked" ? await db.agent.findFirst({
    where: { id: agentId, workspaceId: context.workspace.id, deletedAt: null }, select: { feedEligibleAt: true },
  }) : null;
  if (agent && access.accessFor(agentId, agent.feedEligibleAt !== null) === "locked") {
    redirect(`/agents?workspaceId=${encodeURIComponent(context.workspace.id)}`);
  }
  const profile = await getAgentProfile(context.workspace.id, agentId);
  if (!profile) notFound();
  const defaultTimeZone = await workspaceWatchTimeZone(context.workspace.id);
  const detail = actionId ? await db.action.findFirst({ where: { id: actionId, AND: [access.where, { agentId }] }, select: detailFields }) : null;
  const description = profile.description ?? `${profile.platform ?? profile.name} agent with a track record in your Monologue Agent Feed.`;
  const profileShareData: ShareCardData = {
    kind:"profile",
    snapshotLabel:dateLabel(new Date()),
    agentName:profile.name,
    platform:profile.platform ?? "AI agent",
    totalActions:profile.totalActions,
    activeSince:dateLabel(profile.firstSeen),
    systems:profile.systems.slice(0, 3).map((system) => system.name),
    commonActions:profile.commonActions.slice(0, 3),
  };

  return <>
    <Header product signedIn={Boolean(context.user)} workspaceContext={context} />
    <main className="agent-profile-shell">
      <Link className="profile-back" href={context.user ? `/agents?workspaceId=${encodeURIComponent(context.workspace.id)}` : "/agents"}><ArrowLeft size={15} />My agents</Link>
      {context.user && <p className="workspace-feature-note">{context.workspace.kind === "personal" ? "Personal" : context.workspace.name} · {context.workspace.kind === "personal" ? "Private" : "Shared"}</p>}
      <section className="agent-profile-hero">
        <AgentAvatar name={profile.name} large />
        <div><span className="kicker">{profile.platform ?? "AI agent"}</span><h1>{profile.name}</h1>{profile.connectedByName && <p className="action-person">{profile.connectedByName}&apos;s assistant</p>}<p>{description}</p><small><CheckCircle2 size={14} />{profile.connectedToMonologue ? "Connected to Monologue Agent Feed" : "Seen in your action history"}</small></div>
        <StaticShareCard data={profileShareData} label="Share profile" />
      </section>

      {access.accessFor(agentId, true) !== "locked" && <AgentScheduleForm
        agentId={profile.id}
        workspaceId={context.workspace.id}
        defaultTimeZone={defaultTimeZone}
        initial={{
          expectedEveryHours: profile.expectedEveryHours,
          expectedByHour: profile.expectedByHour,
          graceMinutes: profile.graceMinutes,
          watchTimeZone: profile.watchTimeZone,
          silencedAt: profile.silencedAt?.toISOString() ?? null,
        }}
      />}

      <section className="agent-overview" aria-label="Agent overview">
        <div><strong>{profile.totalActions}</strong><span>Total actions</span></div>
        <div><strong>{profile.actionsLastSevenDays}</strong><span>Last 7 days</span></div>
        <div><strong>{dateLabel(profile.firstSeen)}</strong><span>First seen</span></div>
        <div><strong>{dateLabel(profile.lastActive)}</strong><span>Last active</span></div>
      </section>

      <section className="agent-track-record">
        <div className="track-panel"><span className="kicker">Observed history</span><h2>Has worked with</h2><p>Systems where Monologue Agent Feed has seen this agent take action—not a claim of current access.</p><div className="breakdown-list">{profile.systems.map((system) => <div key={system.name}><strong>{system.name}</strong><span>{system.count} {system.count === 1 ? "action" : "actions"}</span></div>)}</div></div>
        <div className="track-panel"><span className="kicker">Track record</span><h2>Common actions</h2><p>What this agent has historically done in your feed.</p><div className="capability-list">{profile.commonActions.map((action) => <span key={action.name}><b>{action.name}</b><small>{action.count}</small></span>)}</div></div>
      </section>

      <section className="category-breakdown"><div><span className="kicker">Activity mix</span><h2>What it changes</h2></div><div className="activity-pills">{profile.categories.map((category) => { const presentation = categoryPresentation(category.name); return <span key={category.name}><i>{presentation.emoji}</i><b>{presentation.label}</b><small>{category.count}</small></span>; })}</div></section>

      <section className="agent-recent"><div className="agent-recent-heading"><div><span className="kicker">Recent activity</span><h2>Latest changes</h2><p>The 12 most recent actions from this agent.</p></div>{context.user ? <WorkspaceActivityButton workspaceId={context.workspace.id} agentId={profile.id} /> : <Link href={`/feed?agentId=${encodeURIComponent(profile.id)}`}>View all activity</Link>}</div>{profile.recentActions.length > 0 ? <FeedTimeline actions={profile.recentActions} queryString="" basePath={basePath} /> : <div className="empty"><h2>No actions yet</h2><p>This agent’s reported changes will appear here.</p></div>}</section>
    </main>
    {detail && <ActionDetail action={{ ...detail, agentName: profile.name }} workspaceId={context.workspace.id} closeHref={basePath} />}
  </>;
}
