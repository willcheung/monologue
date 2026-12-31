"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { doneGroupFilters, feedHref } from "@/lib/feed-query";
import { isReceiptLink } from "@/lib/receipt";
import type { MorningBrief, MorningBriefItem } from "@/lib/morning-brief";
import { scrollToTimeline } from "./timeline-target";

function briefActionHref(basePath: string, queryString: string, actionId: string) {
  return `${basePath}?${queryString ? `${queryString}&` : ""}action=${encodeURIComponent(actionId)}`;
}

function BriefItem({ item, queryString, basePath, busy, onClear }: {
  item: MorningBriefItem; queryString: string; basePath: string;
  busy: boolean; onClear: () => void;
}) {
  const summaryId = useId();
  const attribution = [item.agentName, item.reportedByUser?.name].filter(Boolean).join(" · ");
  return <li className="morning-brief-item morning-brief-open-item">
    <div className="morning-brief-copy">
      <p className="morning-brief-summary" id={summaryId}>{item.summary}</p>
      <p className="morning-brief-meta">
        {attribution} · {item.system}
        {isReceiptLink(item.url) && <a href={item.url} target="_blank" rel="noreferrer">Open receipt</a>}
      </p>
    </div>
    <div className="morning-brief-actions">
      <Link href={briefActionHref(basePath, queryString, item.id)} prefetch={false} scroll={false} aria-label={`View: ${item.summary} (${attribution})`}>View</Link>
      <button type="button" aria-disabled={busy} aria-describedby={summaryId} onClick={onClear}>Clear</button>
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

function BriefGroup({ title, items, queryString, basePath, onClear, focusBrief }: {
  title: string; items: MorningBriefItem[]; queryString: string; basePath: string;
  onClear: (ids: string[]) => Promise<number>;
  focusBrief: () => void;
}) {
  const headingId = useId();
  const list = useRef<HTMLUListElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (items.length === 0) return null;

  async function clear(ids: string[], rowIndex?: number) {
    if (busy) return;
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>("li button");
    const next = rowIndex === undefined ? undefined : buttons?.[rowIndex + 1] ?? buttons?.[rowIndex - 1];
    if (next) next.focus();
    else focusBrief();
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
    <ul ref={list}>{items.map((item, index) => <BriefItem key={item.id} item={item} queryString={queryString} basePath={basePath} busy={busy} onClear={() => void clear([item.id], index)} />)}</ul>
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

const PENDING_CLEAR_TTL = 2 * 60 * 1000;
type PendingClears = Map<string, number>;

function pendingClearKey(workspaceId: string) {
  return `monologue:morning-brief:pending-clears:${workspaceId}`;
}

function readPendingClears(key: string): PendingClears {
  try {
    const entries: unknown = JSON.parse(window.sessionStorage.getItem(key) ?? "[]");
    const now = Date.now();
    const pending: PendingClears = new Map();
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (!Array.isArray(entry)) continue;
        const [id, timestamp] = entry;
        if (typeof id === "string" && typeof timestamp === "number" && timestamp <= now && timestamp > now - PENDING_CLEAR_TTL) {
          pending.set(id, timestamp);
        }
      }
    }
    return pending;
  } catch {
    return new Map();
  }
}

function writePendingClears(key: string, pending: PendingClears) {
  try {
    if (pending.size) window.sessionStorage.setItem(key, JSON.stringify([...pending]));
    else window.sessionStorage.removeItem(key);
  } catch {
    // The in-memory mask still works if storage is unavailable.
  }
}

const EMPTY_BRIEF: MorningBrief = {
  since: "", timeZone: "UTC", needsYou: [], failed: [], waiting: [], hasntReported: [], done: [], doneItems: [], doneCount: 0, reportedAmounts: [],
};

export function MorningBriefPanel({ initialBrief, brief: briefProp, workspaceId, queryString, demoMode = false, basePath = "/feed" }: {
  initialBrief?: MorningBrief; brief?: MorningBrief; workspaceId: string; queryString: string; demoMode?: boolean; basePath?: string;
}) {
  const seed = briefProp ?? initialBrief;
  const router = useRouter();
  const [localized, setLocalized] = useState<MorningBrief>();
  const [clearedIds, setClearedIds] = useState<Map<string, "pending" | "saved">>(() => new Map());
  const [previousSeed, setPreviousSeed] = useState(seed);
  const recoveredWorkspace = useRef<string>(null);
  const [demoSaveFailed, setDemoSaveFailed] = useState(false);
  const [pausedAgents, setPausedAgents] = useState<string[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const stored = useSyncExternalStore(
    demoMode ? subscribeToDemoStorage : ignoreStorage,
    demoMode ? readDemoStorage : emptyStorage,
    emptyStorage,
  );
  const storedIds = new Set(demoClearedIds(stored));
  const openBrief = seed ?? EMPTY_BRIEF;
  const brief = localized ?? openBrief;

  // Once a clear is confirmed, the next seed is authoritative, even if it
  // already shows the item reopened by another client.
  if (!demoMode && seed !== previousSeed) {
    setPreviousSeed(seed);
    setClearedIds(current => new Map([...current].filter(([, state]) => state === "pending")));
  }

  const submitClears = useCallback(async (pending: PendingClears) => {
    const key = pendingClearKey(workspaceId);
    let leavingPage = false;
    const markLeavingPage = () => { leavingPage = true; };
    window.addEventListener("beforeunload", markLeavingPage);
    window.addEventListener("pagehide", markLeavingPage);
    setClearedIds(current => {
      const next = new Map(current);
      for (const id of pending.keys()) next.set(id, "pending");
      return next;
    });
    const results = await Promise.all([...pending].map(async ([id, timestamp]) => {
      const response = await fetch(`/api/actions/${encodeURIComponent(id)}/triage`, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json", "x-monologue-workspace": workspaceId },
        body: JSON.stringify({ state: "dismissed", onlyIfOpen: true }),
      }).catch(() => null);
      const saved = response?.ok ?? false;

      // A fetch rejected during unload may still commit. Let the next page
      // retry it if the original page never received a confirmation.
      if (response || !leavingPage) {
        const stored = readPendingClears(key);
        if (stored.get(id) === timestamp) stored.delete(id);
        writePendingClears(key, stored);
      }
      setClearedIds(current => {
        const next = new Map(current);
        if (saved) next.set(id, "saved");
        else next.delete(id);
        return next;
      });
      return saved;
    }));
    window.removeEventListener("beforeunload", markLeavingPage);
    window.removeEventListener("pagehide", markLeavingPage);
    const failed = results.filter(saved => !saved).length;
    if (failed < pending.size) router.refresh();
    return failed;
  }, [router, workspaceId]);

  useEffect(() => {
    if (demoMode || recoveredWorkspace.current === workspaceId) return;
    recoveredWorkspace.current = workspaceId;
    const key = pendingClearKey(workspaceId);
    const pending = readPendingClears(key);
    writePendingClears(key, pending);
    if (pending.size) queueMicrotask(() => void submitClears(pending));
  }, [demoMode, submitClears, workspaceId]);

  useEffect(() => {
    if (demoMode || !seed) return;
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!timeZone || timeZone === seed.timeZone) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ workspaceId, view: "brief", timeZone });
    void fetch(`/api/feed?${query}`, { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(next => { if (next && !controller.signal.aborted) setLocalized(next); })
      .catch(() => {});
    return () => controller.abort();
  }, [demoMode, seed, workspaceId]);

  async function clearItems(ids: string[]) {
    if (demoMode) {
      setClearedIds(current => new Map([...current, ...ids.map(id => [id, "saved"] as const)]));
      try {
        const next = new Set([...demoClearedIds(readDemoStorage()), ...clearedIds.keys(), ...ids]);
        window.localStorage.setItem(DEMO_CLEARED_KEY, JSON.stringify([...next]));
        setDemoSaveFailed(false);
      } catch {
        setDemoSaveFailed(true);
      }
      return 0;
    }

    const timestamp = Date.now();
    const pending = new Map(ids.map(id => [id, timestamp]));
    const key = pendingClearKey(workspaceId);
    writePendingClears(key, new Map([...readPendingClears(key), ...pending]));
    return submitClears(pending);
  }

  const visible = (items: MorningBriefItem[]) => items.filter(item => !clearedIds.has(item.id) && !storedIds.has(item.id));

  if (!seed) return null;

  const amounts = brief.reportedAmounts.map(amount => amount.label).join(" · ");
  const focusBrief = () => heading.current?.focus();

  return <section className="morning-brief" aria-label="Morning brief">
    <div className="morning-brief-heading">
      <h2 ref={heading} tabIndex={-1}>Morning brief</h2>
      <p>Since 6:00 PM yesterday. Open items stay until you clear them.</p>
    </div>
    {demoSaveFailed && <p role="status">Cleared for now. This browser blocked saving it, so it will be back after a reload.</p>}
    <BriefGroup title="Needs you" items={visible(openBrief.needsYou)} queryString={queryString} basePath={basePath} onClear={clearItems} focusBrief={focusBrief} />
    <BriefGroup title="Failed" items={visible(openBrief.failed)} queryString={queryString} basePath={basePath} onClear={clearItems} focusBrief={focusBrief} />
    <BriefGroup title="Waiting elsewhere" items={visible(openBrief.waiting)} queryString={queryString} basePath={basePath} onClear={clearItems} focusBrief={focusBrief} />
    <SilenceGroup items={openBrief.hasntReported.filter(item => !pausedAgents.includes(item.agentId))} workspaceId={workspaceId} demoMode={demoMode} basePath={basePath} onPause={agentId => setPausedAgents(current => [...current, agentId])} />
    <section className="morning-brief-group">
      <h3>Done</h3>
      {brief.doneCount === 0
        ? <p>No completed reports in this window.</p>
        : <ul className="morning-brief-done">
          {brief.done.map(group => {
            const destination = demoMode ? `${basePath}?${new URLSearchParams({ agent: group.agentName })}`
              : feedHref(workspaceId, doneGroupFilters(group, brief.since));
            const href = `${destination}#timeline`;
            const label = group.label ?? group.agentName;
            return <li key={href}>
              <Link href={href} prefetch={false} scroll={false}
                aria-label={`Filter timeline to ${label}: ${group.count} completed`}
                onNavigate={event => {
                  if (destination !== `${basePath}?${queryString}`) return;
                  if (window.location.pathname + window.location.search + window.location.hash === href) event.preventDefault();
                  scrollToTimeline();
                }}>
                <span>{label}</span>
                <span>{group.count} completed</span>
              </Link>
            </li>;
          })}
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
