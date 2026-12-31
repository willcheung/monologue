"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { feedHref } from "@/lib/feed-query";
import { isReceiptLink } from "@/lib/receipt";
import type { MorningBrief, MorningBriefItem } from "@/lib/morning-brief";

function briefActionHref(basePath: string, queryString: string, actionId: string) {
  return `${basePath}?${queryString ? `${queryString}&` : ""}action=${encodeURIComponent(actionId)}`;
}

function BriefItem({ item, queryString, basePath, busy, onClear }: {
  item: MorningBriefItem; queryString: string; basePath: string;
  busy: boolean; onClear: () => void;
}) {
  const summaryId = useId();
  return <li className="morning-brief-item morning-brief-open-item">
    <div className="morning-brief-copy">
      <p className="morning-brief-summary" id={summaryId}>{item.summary}</p>
      <p className="morning-brief-meta">
        {item.agentName}{item.reportedByUser?.name ? ` · ${item.reportedByUser.name}` : ""} · {item.system}
        {isReceiptLink(item.url) && <a href={item.url} target="_blank" rel="noreferrer">Open receipt</a>}
      </p>
    </div>
    <div className="morning-brief-actions">
      <Link href={briefActionHref(basePath, queryString, item.id)} prefetch={false} scroll={false} aria-describedby={summaryId}>View</Link>
      <button type="button" disabled={busy} aria-describedby={summaryId} onClick={onClear}>Clear</button>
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

function BriefGroup({ title, items, queryString, basePath, onClear }: {
  title: string; items: MorningBriefItem[]; queryString: string; basePath: string;
  onClear: (ids: string[]) => Promise<number>;
}) {
  const headingId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (items.length === 0) return null;

  async function clear(ids: string[]) {
    setBusy(true);
    setError("");
    const failed = await onClear(ids);
    if (failed > 0) setError(failed === 1 ? "Could not clear 1 item. Try again." : `Could not clear ${failed} items. Try again.`);
    setBusy(false);
  }

  return <section className="morning-brief-group" aria-labelledby={headingId}>
    <div className="morning-brief-group-heading">
      <h3 id={headingId}>{title}</h3>
      <button type="button" disabled={busy} onClick={() => void clear(items.map(item => item.id))}>Clear all</button>
    </div>
    <ul>{items.map(item => <BriefItem key={item.id} item={item} queryString={queryString} basePath={basePath} busy={busy} onClear={() => void clear([item.id])} />)}</ul>
    {error && <p role="alert">{error}</p>}
  </section>;
}

const DEMO_CLEARED_KEY = "monologue:demo:morning-brief:cleared";
const emptyStorage = () => "";

function readDemoStorage() {
  try {
    return window.localStorage.getItem(DEMO_CLEARED_KEY) ?? "";
  } catch {
    return "";
  }
}

function demoClearedIds(stored: string): string[] {
  if (!stored) return [];
  try {
    const ids: unknown = JSON.parse(stored);
    return Array.isArray(ids) ? ids.filter(id => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function subscribeToDemoStorage(listener: () => void) {
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

const ignoreStorage = () => () => {};

const EMPTY_BRIEF: MorningBrief = {
  since: "", timeZone: "UTC", needsYou: [], failed: [], waiting: [], hasntReported: [], done: [], doneItems: [], doneCount: 0, reportedAmounts: [],
};

export function MorningBriefPanel({ initialBrief, brief: briefProp, workspaceId, queryString, demoMode = false, basePath = "/feed" }: {
  initialBrief?: MorningBrief; brief?: MorningBrief; workspaceId: string; queryString: string; demoMode?: boolean; basePath?: string;
}) {
  const seed = briefProp ?? initialBrief;
  const router = useRouter();
  const [localized, setLocalized] = useState<{ seed: MorningBrief; brief: MorningBrief }>();
  const [clearedIds, setClearedIds] = useState<Set<string>>(() => new Set());
  const [pausedAgents, setPausedAgents] = useState<string[]>([]);
  const stored = useSyncExternalStore(
    demoMode ? subscribeToDemoStorage : ignoreStorage,
    demoMode ? readDemoStorage : emptyStorage,
    emptyStorage,
  );
  const storedIds = new Set(demoClearedIds(stored));
  const brief = localized && localized.seed === seed ? localized.brief : seed ?? EMPTY_BRIEF;

  useEffect(() => {
    if (demoMode || !seed) return;
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timeZone || timeZone === seed.timeZone) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ workspaceId, view: "brief", timeZone });
    void fetch(`/api/feed?${query}`, { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(next => { if (next && !controller.signal.aborted) setLocalized({ seed, brief: next }); })
      .catch(() => {});
    return () => controller.abort();
  }, [demoMode, seed, workspaceId]);

  async function clearItems(ids: string[]) {
    setClearedIds(current => new Set([...current, ...ids]));
    if (demoMode) {
      try {
        const next = new Set([...demoClearedIds(readDemoStorage()), ...clearedIds, ...ids]);
        window.localStorage.setItem(DEMO_CLEARED_KEY, JSON.stringify([...next]));
      } catch {
        // Keep the optimistic state when browser storage is unavailable.
      }
      return 0;
    }

    const failed = new Set<string>();
    for (const id of ids) {
      try {
        const response = await fetch(`/api/actions/${encodeURIComponent(id)}/triage`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-monologue-workspace": workspaceId },
          body: JSON.stringify({ state: "dismissed" }),
        });
        if (!response.ok) failed.add(id);
      } catch {
        failed.add(id);
      }
    }

    if (failed.size > 0) {
      setClearedIds(current => new Set([...current].filter(id => !failed.has(id))));
    }
    if (failed.size < ids.length) router.refresh();
    return failed.size;
  }

  const visible = (items: MorningBriefItem[]) => items.filter(item => !clearedIds.has(item.id) && !storedIds.has(item.id));

  if (!seed) return null;

  const amounts = brief.reportedAmounts.map(amount => amount.label).join(" · ");

  return <section className="morning-brief" aria-label="Morning brief">
    <div className="morning-brief-heading">
      <h2>Morning brief</h2>
      <p>Since 6:00 PM yesterday. Open items stay until you clear them.</p>
    </div>
    <BriefGroup title="Needs you" items={visible(brief.needsYou)} queryString={queryString} basePath={basePath} onClear={clearItems} />
    <BriefGroup title="Failed" items={visible(brief.failed)} queryString={queryString} basePath={basePath} onClear={clearItems} />
    <BriefGroup title="Waiting elsewhere" items={visible(brief.waiting)} queryString={queryString} basePath={basePath} onClear={clearItems} />
    <SilenceGroup items={(brief.hasntReported ?? []).filter(item => !pausedAgents.includes(item.agentId))} workspaceId={workspaceId} demoMode={demoMode} basePath={basePath} onPause={agentId => setPausedAgents(current => [...current, agentId])} />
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
