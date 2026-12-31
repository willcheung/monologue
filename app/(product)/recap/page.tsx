import Link from "next/link";
import { headers } from "next/headers";
import { AlertTriangle, Bot, Boxes, CalendarDays } from "lucide-react";
import { Header } from "@/components/header";
import { CategoryBar } from "@/components/category-bar";
import { SketchLedgerChart } from "@/components/sketch-ledger-chart";
import { StaticShareCard, type ShareCardData } from "@/components/static-share-card";
import { listRecapAgents } from "@/lib/agents";
import { privateAgentLabels } from "@/lib/agent-names";
import { categoryPresentation } from "@/lib/constants";
import { getWeeklyLedger } from "@/lib/weekly-ledger";
import { requireWorkspacePage } from "@/lib/workspace-page";
import { AgentBriefing } from "@/components/agent-briefing";
import { buildFeedBriefings } from "@/lib/feed-briefing";
import { feedHref } from "@/lib/feed-query";
import { ledgerAgentKey, weeklyLedgerBounds, validatedTimeZone } from "@/lib/ledger";
import { mcpEnabled, mcpIssuer } from "@/lib/mcp-oauth";
import { ActivityMatrix } from "@/components/activity-matrix";
import { AgentConnectControl } from "@/components/agent-connect-control";
import { getWorkspaceActivity } from "@/lib/workspace-activity";
import { getSetupContext } from "@/lib/setup-context";

export const dynamic = "force-dynamic";

export default async function RecapPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const context = await requireWorkspacePage("/recap", params.workspaceId, {
    briefing: params.briefing === "weekly" ? "weekly" : undefined,
  });
  const requestHeaders = await headers();
  const requestedTimeZone = requestHeaders.get("x-vercel-ip-timezone") || "UTC";
  const timeZone = validatedTimeZone(requestedTimeZone);
  const now = new Date();
  const range = weeklyLedgerBounds(now, timeZone);
  const [ledger, agents, activity] = await Promise.all([
    getWeeklyLedger(context.workspace.id, now, timeZone, range),
    listRecapAgents(context.workspace.id),
    getWorkspaceActivity(context.workspace.id, now, timeZone),
  ]);
  const weekToDate = { from: range.from.toISOString(), to: now.toISOString() };
  const setup = activity.totalActions === 0 ? await getSetupContext(context) : null;
  const briefing = buildFeedBriefings({ workspace: { id: context.workspace.id, name: context.workspace.kind === "personal" ? "Personal" : context.workspace.name }, origin: mcpIssuer(), now, timeZone, readingEnabled: Boolean(context.user) && mcpEnabled(), filters: { from: range.from.toISOString(), to: range.to.toISOString() } });
  const labels = privateAgentLabels(agents.map(agent => ({
    id: agent.id, name: agent.name, person: context.workspace.kind === "shared" ? agent.connectedByName : undefined,
  })));
  // Keep the private legend separate from the untouched export data below.
  const chartAgents = ledger.agents.map(agent => agent.id
    ? { ...agent, name: labels.get(agent.id) ?? agent.name } : agent);
  const snapshotKeys = new Map(ledger.agents.map(({ id, name }, index) => [ledgerAgentKey(id, name), index]));
  const shareData: ShareCardData = {
    kind:"recap",
    periodLabel:ledger.periodLabel,
    snapshotLabel:ledger.snapshotLabel,
    totalChanges:ledger.totalChanges,
    activeAgents:ledger.activeAgents,
    topAgent:ledger.topAgent?.name ?? "No activity yet",
    topSystem:ledger.topSystem?.name ?? "No activity yet",
    // Snapshot-local ordinals distinguish same-named agents without sharing IDs.
    agents:ledger.agents.map(({ name, count }, key) => ({ key, name, count })),
    days:ledger.days.map(({ weekday, count, agents }) => ({ weekday, count, agents:agents.map(({ id, name, count:agentCount }) => ({
      key:snapshotKeys.get(ledgerAgentKey(id, name))!, name, count:agentCount,
    })) })),
  };

  return <>
    <Header product signedIn={Boolean(context.user)} workspaceContext={context} />
    <main className="recap-shell">
      <section className="recap-intro">
        <div><span className="kicker">{context.workspace.kind === "personal" ? "Personal" : context.workspace.name}</span><h1>Your recap.</h1><p>See what your agents completed over the last 7 and 28 days.</p></div>
      </section>

      <ActivityMatrix key={`activity:${context.workspace.id}`} snapshot={activity} setup={setup ? <AgentConnectControl instanceUrl={setup.origin} mcpUrl={setup.mcpAvailable ? setup.mcpUrl : undefined} basePrompt={setup.prompt} /> : undefined}>
        <section className="activity-weekly" aria-labelledby="weekly-chart-heading">
          <div className="activity-chart-heading"><h3 id="weekly-chart-heading">Last 7 days</h3><p>{ledger.periodLabel}</p></div>
          <div className="activity-weekly-plot"><SketchLedgerChart days={ledger.days} agents={chartAgents} periodLabel={ledger.periodLabel} /></div>
          <p className="activity-help">Reported completed actions by agent, each day.</p>
          <div className="activity-chart-share"><StaticShareCard data={shareData} label="Share weekly recap" /></div>
        </section>
      </ActivityMatrix>

      <section className="ledger-mix" aria-labelledby="category-heading">
        <div>
          <h2 id="category-heading">Work by category</h2>
          <p className="activity-help">Completed actions · {ledger.periodLabel}</p>
        </div>
        {ledger.categories.length > 0 ? (
          <ol className="category-bars" role="list">
            {ledger.categories.map(({ name, count }, index) => {
              const { emoji, label } = categoryPresentation(name);
              const href = feedHref(context.workspace.id, { ...weekToDate, category: name, status: "completed" });
              return (
                <li key={name}>
                  <Link href={href} aria-label={`View ${count} completed ${label} ${count === 1 ? "action" : "actions"} in the feed`}>
                    <span><span aria-hidden="true">{emoji}</span> {label}</span>
                    <CategoryBar count={count} maximum={ledger.categories[0].count} seed={900 + index} />
                    <strong>{count}</strong>
                    <span aria-hidden="true">→</span>
                  </Link>
                </li>
              );
            })}
          </ol>
        ) : <p>No completed actions in this period.</p>}
      </section>

      <AgentBriefing key={JSON.stringify([context.workspace.id, params.briefing === "weekly"])} {...briefing} defaultOpen={params.briefing === "weekly"} />

      <section className="ledger-highlights" aria-label="Weekly highlights">
        <div><Bot size={18} /><span>Most active agent</span><strong>{chartAgents[0]?.name ?? "—"}</strong><small>{ledger.topAgent ? `${ledger.topAgent.count} changes` : "No completed changes"}</small></div>
        <div><Boxes size={18} /><span>Most-used system</span><strong>{ledger.topSystem?.name ?? "—"}</strong><small>{ledger.topSystem ? `${ledger.topSystem.count} changes` : "No completed changes"}</small></div>
        <div><CalendarDays size={18} /><span>Busiest day</span><strong>{ledger.busiestDay?.name ?? "—"}</strong><small>{ledger.busiestDay ? `${ledger.busiestDay.count} completed actions` : "No completed actions"}</small></div>
      </section>

      {ledger.failedAttempts > 0 && <aside className="ledger-failures"><AlertTriangle size={17} /><div>
        <strong>{ledger.failedAttempts} {ledger.failedAttempts === 1 ? "attempt" : "attempts"} failed in the last 7 days</strong>
        <Link href={feedHref(context.workspace.id, { ...weekToDate, status: "failed" })}>Review failed actions →</Link>
      </div></aside>}
      {context.role === "owner" && <p className="workspace-feature-note recap-settings"><Link href={`/settings/reports?workspaceId=${encodeURIComponent(context.workspace.id)}`}>Morning email settings</Link></p>}
    </main>
  </>;
}
