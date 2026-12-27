"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { feedHref } from "@/lib/feed-query";
import { isReceiptLink } from "@/lib/receipt";
import type { MorningBrief, MorningBriefItem } from "@/lib/morning-brief";

function briefActionHref(basePath: string, queryString: string, actionId: string) {
  return `${basePath}?${queryString ? `${queryString}&` : ""}action=${encodeURIComponent(actionId)}`;
}

function BriefItem({ item, workspaceId, queryString, demoMode, basePath, onTriage }: {
  item: MorningBriefItem; workspaceId: string; queryString: string; demoMode: boolean; basePath: string;
  onTriage: (id: string, state: "resolved" | "dismissed" | null) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const href = briefActionHref(basePath, queryString, item.id);
  const triaged = item.triageState === "resolved" || item.triageState === "dismissed";

  async function triage(state: "resolved" | "dismissed" | null) {
    if (demoMode) {
      onTriage(item.id, state);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/actions/${encodeURIComponent(item.id)}/triage`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-monologue-workspace": workspaceId },
        body: JSON.stringify({ state }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not update this item.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not update this item.");
    } finally {
      setBusy(false);
    }
  }

  return <li className="morning-brief-item">
    <div className="morning-brief-copy">
      <Link href={href} prefetch={false} scroll={false}>{item.summary}</Link>
      <p>{item.agentName}{item.reportedByUser?.name ? ` · ${item.reportedByUser.name}` : ""} · {item.system}</p>
      {isReceiptLink(item.url) && <a href={item.url} target="_blank" rel="noreferrer">Open receipt</a>}
      {triaged && <span className="triage-tag">{item.triageState}</span>}
      {error && <p role="alert">{error}</p>}
    </div>
    <div className="morning-brief-actions">
      {triaged
        ? <button type="button" disabled={busy} onClick={() => void triage(null)}>Undo</button>
        : <>
          <button type="button" disabled={busy} onClick={() => void triage("resolved")}>Resolve</button>
          <button type="button" disabled={busy} onClick={() => void triage("dismissed")}>Dismiss</button>
        </>}
    </div>
  </li>;
}

function SilenceGroup({ items, workspaceId, demoMode, basePath, onPause }: {
  items: MorningBrief["hasntReported"]; workspaceId: string; demoMode: boolean; basePath: string;
  onPause: (agentId: string) => void;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  if (items.length === 0) return null;

  async function pause(agentId: string) {
    if (demoMode) {
      onPause(agentId);
      return;
    }
    setBusyId(agentId);
    setError("");
    try {
      const response = await fetch(`/api/agents/${encodeURIComponent(agentId)}/watch`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-monologue-workspace": workspaceId },
        body: JSON.stringify({ paused: true }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not pause this watch.");
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not pause this watch.");
    } finally {
      setBusyId(null);
    }
  }

  return <section className="morning-brief-group">
    <h3>Hasn&apos;t reported</h3>
    <p>A missing report can be a false alarm if the agent ran without reporting.</p>
    <ul>{items.map(item => <li key={item.agentId} className="morning-brief-item">
      <div className="morning-brief-copy">
        <Link href={demoMode ? basePath : feedHref(workspaceId, { agentId: item.agentId })}>{item.message}</Link>
      </div>
      <div className="morning-brief-actions">
        <button type="button" disabled={busyId === item.agentId} onClick={() => void pause(item.agentId)}>Pause watch</button>
      </div>
    </li>)}</ul>
    {error && <p role="alert">{error}</p>}
  </section>;
}

function BriefGroup({ title, items, workspaceId, queryString, demoMode, basePath, onTriage }: {
  title: string; items: MorningBriefItem[]; workspaceId: string; queryString: string;
  demoMode: boolean; basePath: string; onTriage: (id: string, state: "resolved" | "dismissed" | null) => void;
}) {
  if (items.length === 0) return null;
  return <section className="morning-brief-group">
    <h3>{title}</h3>
    <ul>{items.map(item => <BriefItem key={item.id} item={item} workspaceId={workspaceId} queryString={queryString} demoMode={demoMode} basePath={basePath} onTriage={onTriage} />)}</ul>
  </section>;
}

function mapTriage(items: MorningBriefItem[], id: string, triageState: string | null) {
  return items.map(item => item.id === id ? { ...item, triageState } : item);
}

const EMPTY_BRIEF: MorningBrief = {
  since: "", timeZone: "UTC", needsYou: [], failed: [], waiting: [], hasntReported: [], done: [], doneItems: [], doneCount: 0, reportedAmounts: [],
};

export function MorningBriefPanel({ initialBrief, brief: briefProp, workspaceId, queryString, demoMode = false, basePath = "/feed" }: {
  initialBrief?: MorningBrief; brief?: MorningBrief; workspaceId: string; queryString: string; demoMode?: boolean; basePath?: string;
}) {
  const seed = briefProp ?? initialBrief;
  const [brief, setBrief] = useState(seed ?? EMPTY_BRIEF);

  useEffect(() => {
    if (demoMode || !seed) return;
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timeZone || timeZone === seed.timeZone) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ workspaceId, view: "brief", timeZone });
    void fetch(`/api/feed?${query}`, { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(next => { if (next) setBrief(next); })
      .catch(() => {});
    return () => controller.abort();
  }, [demoMode, seed, workspaceId]);

  function triageLocally(id: string, state: "resolved" | "dismissed" | null) {
    setBrief(current => ({
      ...current,
      needsYou: mapTriage(current.needsYou, id, state),
      failed: mapTriage(current.failed, id, state),
      waiting: mapTriage(current.waiting, id, state),
    }));
  }

  function pauseLocally(agentId: string) {
    setBrief(current => ({
      ...current,
      hasntReported: current.hasntReported.filter(item => item.agentId !== agentId),
    }));
  }

  if (!seed) return null;

  const amounts = brief.reportedAmounts.map(amount => amount.label).join(" · ");

  return <section className="morning-brief" aria-label="Morning brief">
    <div className="morning-brief-heading">
      <h2>Morning brief</h2>
      <p>Since 6:00 PM yesterday. Open items stay until you clear them.</p>
    </div>
    <BriefGroup title="Needs you" items={brief.needsYou} workspaceId={workspaceId} queryString={queryString} demoMode={demoMode} basePath={basePath} onTriage={triageLocally} />
    <BriefGroup title="Failed" items={brief.failed} workspaceId={workspaceId} queryString={queryString} demoMode={demoMode} basePath={basePath} onTriage={triageLocally} />
    <BriefGroup title="Waiting elsewhere" items={brief.waiting} workspaceId={workspaceId} queryString={queryString} demoMode={demoMode} basePath={basePath} onTriage={triageLocally} />
    <SilenceGroup items={brief.hasntReported ?? []} workspaceId={workspaceId} demoMode={demoMode} basePath={basePath} onPause={pauseLocally} />
    <section className="morning-brief-group">
      <h3>Done</h3>
      {brief.doneCount === 0
        ? <p>No completed reports in this window.</p>
        : <ul className="morning-brief-done">
          {brief.done.map(group => <li key={group.agentId ?? group.agentName}>
            <Link href={demoMode ? basePath : feedHref(workspaceId, {
              ...(group.agentId ? { agentId: group.agentId } : { agent: group.agentName }),
              status: "completed",
              from: brief.since,
            })}>{group.agentName}</Link>
            <span>{group.count} completed</span>
          </li>)}
        </ul>}
    </section>
    {brief.reportedAmounts.length > 0 && <p className="morning-brief-amounts">Reported amounts: {amounts}</p>}
  </section>;
}

export function MorningBrief(props: {
  brief: MorningBrief; workspaceId: string; queryString: string; demoMode?: boolean; basePath?: string;
}) {
  return <MorningBriefPanel {...props} />;
}
