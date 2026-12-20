"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { feedHref } from "@/lib/feed-query";
import { isReceiptLink } from "@/lib/receipt";
import type { MorningBrief, MorningBriefItem } from "@/lib/morning-brief";

function BriefItem({ item, workspaceId, queryString }: { item: MorningBriefItem; workspaceId: string; queryString: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const href = `/feed?${queryString ? `${queryString}&` : ""}action=${encodeURIComponent(item.id)}`;
  const triaged = item.triageState === "resolved" || item.triageState === "dismissed";

  async function triage(state: "resolved" | "dismissed" | null) {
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
    <div>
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

function BriefGroup({ title, items, workspaceId, queryString }: {
  title: string; items: MorningBriefItem[]; workspaceId: string; queryString: string;
}) {
  if (items.length === 0) return null;
  return <section className="morning-brief-group">
    <h3>{title}</h3>
    <ul>{items.map(item => <BriefItem key={item.id} item={item} workspaceId={workspaceId} queryString={queryString} />)}</ul>
  </section>;
}

export function MorningBriefPanel({ initialBrief, workspaceId, queryString }: {
  initialBrief: MorningBrief; workspaceId: string; queryString: string;
}) {
  const [brief, setBrief] = useState(initialBrief);

  useEffect(() => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timeZone || timeZone === initialBrief.timeZone) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ workspaceId, view: "brief", timeZone });
    void fetch(`/api/feed?${query}`, { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(next => { if (next) setBrief(next); })
      .catch(() => {});
    return () => controller.abort();
  }, [initialBrief, workspaceId]);

  const amounts = brief.reportedAmounts.map(amount => amount.label).join(" · ");

  return <section className="morning-brief" aria-label="Morning brief">
    <div className="morning-brief-heading">
      <h2>Morning brief</h2>
      <p>Since 6:00 PM yesterday. Open items stay until you clear them.</p>
    </div>
    <BriefGroup title="Needs you" items={brief.needsYou} workspaceId={workspaceId} queryString={queryString} />
    <BriefGroup title="Failed" items={brief.failed} workspaceId={workspaceId} queryString={queryString} />
    <BriefGroup title="Waiting elsewhere" items={brief.waiting} workspaceId={workspaceId} queryString={queryString} />
    <section className="morning-brief-group">
      <h3>Done</h3>
      {brief.doneCount === 0
        ? <p>No completed reports in this window.</p>
        : <ul className="morning-brief-done">
          {brief.done.map(group => <li key={group.agentId ?? group.agentName}>
            <Link href={feedHref(workspaceId, {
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
