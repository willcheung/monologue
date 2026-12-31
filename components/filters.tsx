"use client";

import { useCallback, useRef, useState, type FormEvent } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CATEGORIES, categoryPresentation } from "@/lib/constants";
import { feedFilters, feedHref, feedStatuses, type FeedFilters } from "@/lib/feed-query";
import { actionDateBounds } from "@/lib/action-dates";
import type { feedOptions } from "@/lib/feed-page";
import { useBrowserTime, utcTimestamp } from "@/lib/use-browser-time";
import { scrollToTimeline } from "./timeline-target";

type Options = Awaited<ReturnType<typeof feedOptions>>;
type FilterKey = Exclude<keyof FeedFilters, "search" | "grokBotName">;

function statusLabel(status: string) {
  return status === "attention" ? "Open items" : status[0].toUpperCase() + status.slice(1);
}

function calendarDate(value: string, local: boolean) {
  if (!value.includes("T") || !local) return value.slice(0, 10);
  const date = new Date(value);
  if (!Number.isFinite(+date)) return "";
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function dateLabel(value: string, local: boolean) {
  if (!value.includes("T")) return value;
  const date = new Date(value);
  if (!Number.isFinite(+date)) return value;
  if (!local) return utcTimestamp(date);
  const format = new Intl.DateTimeFormat("en-US", {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  });
  return format.format(date);
}

function DateFilter({ name, value = "" }: { name: "from" | "to"; value?: string }) {
  const local = useBrowserTime();
  const [edited, setEdited] = useState<string>();
  // Exact Recap snapshots must survive other edits. Only a user-picked day expands to local bounds.
  let bound = edited ?? value;
  if (edited) {
    const day = new Date(`${edited}T00:00:00`);
    // The final hour can repeat. Count up to the first instant of the next day.
    if (name === "to") day.setTime(day.setHours(24, 0, 0, 0) - 1);
    if (Number.isFinite(+day)) bound = day.toISOString();
  }
  return <label>{name === "from" ? "From" : "To"}
    <input type="date" max="9999-12-31" value={edited ?? calendarDate(value, local)} onChange={event => setEdited(event.target.value)} />
    <input type="hidden" name={name} value={bound} />
  </label>;
}

function AgentFilter({ choices, params, selectedAgent }: {
  choices: Options["agentChoices"]; params: FeedFilters; selectedAgent?: string;
}) {
  const scoped = params.grokBotName !== undefined;
  const [selected, setSelected] = useState(scoped ? "brief" : params.agentId ? `id:${params.agentId}` : params.agent ? `name:${params.agent}` : "");
  const items = choices.map(({ id, label }) => ({
    value: id ? `id:${id}` : `name:${label}`,
    label: scoped && (id ? id === params.agentId : label === params.agent) ? `${label} · all reports` : label,
  }));
  if (scoped) items.unshift({ value: "brief", label: params.grokBotName || selectedAgent || params.agent || "Selected agent" });
  if (selected && !items.some(item => item.value === selected)) {
    items.unshift({ value: selected, label: selectedAgent || params.agent || "Selected agent" });
  }
  return <label>Agent
    <select value={selected} onChange={event => setSelected(event.target.value)}>
      <option value="">All agents</option>
      {items.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
    </select>
    {selected === "brief" ? <>
      <input type="hidden" name={params.agentId ? "agentId" : "agent"} value={params.agentId ?? params.agent} />
      <input type="hidden" name="grokBotName" value={params.grokBotName} />
    </> : selected && <input type="hidden" name={selected.startsWith("id:") ? "agentId" : "agent"} value={selected.slice(selected.indexOf(":") + 1)} />}
  </label>;
}

function choicesWithCurrent(choices: string[] = [], current?: string) {
  return current && !choices.includes(current) ? [current, ...choices] : choices;
}

export function Filters({ workspaceId, params, selectedAgent }: {
  workspaceId: string; params: FeedFilters; selectedAgent?: string;
}) {
  const router = useRouter();
  const local = useBrowserTime();
  const [options, setOptions] = useState<Options | null>(null);
  const [failed, setFailed] = useState(false);
  const [rangeError, setRangeError] = useState(false);
  const [open, setOpen] = useState(false);
  const pending = useRef(false);
  const menu = useRef<HTMLDetailsElement>(null);

  const loadOptions = useCallback(async () => {
    if (options || pending.current) return;
    pending.current = true;
    setFailed(false);
    try {
      const query = new URLSearchParams({ workspaceId, view: "filters" });
      const response = await fetch(`/api/feed?${query}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load filter choices");
      setOptions(await response.json());
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
    }
  }, [options, workspaceId]);

  // Native details can open before React attaches the toggle listener.
  const attachMenu = useCallback((element: HTMLDetailsElement | null) => {
    menu.current = element;
    if (element?.open) {
      setOpen(true);
      void loadOptions();
    }
  }, [loadOptions]);

  function navigateFromTimeline(href: string) {
    if (window.location.hash !== "#timeline") return false;
    const target = `${href}#timeline`;
    if (window.location.pathname + window.location.search + window.location.hash === target) scrollToTimeline();
    else router.push(target, { scroll: false });
    return true;
  }

  function keepTimeline(href: string, event: { preventDefault(): void }) {
    if (navigateFromTimeline(href)) event.preventDefault();
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = new URLSearchParams();
    new FormData(event.currentTarget).forEach((value, key) => query.set(key, String(value)));
    const filters = feedFilters(query);
    const { from, to } = actionDateBounds(filters.from, filters.to);
    if (from && to && from > to) {
      setRangeError(true);
      menu.current!.open = true;
      return;
    }
    setRangeError(false);
    menu.current!.open = false;
    const href = feedHref(workspaceId, filters);
    if (navigateFromTimeline(href)) return;
    window.scrollTo({ top: 0, behavior: "instant" });
    router.push(href);
  }

  const active: [FilterKey, string][] = [];
  if (params.agentId) active.push(["agentId", params.grokBotName || options?.agentChoices.find(item => item.id === params.agentId)?.label || selectedAgent || "Selected agent"]);
  if (params.agent) active.push(["agent", params.grokBotName || params.agent]);
  if (params.category) active.push(["category", categoryPresentation(params.category).label]);
  if (params.status) active.push(["status", statusLabel(params.status)]);
  if (params.system) active.push(["system", params.system]);
  if (params.project) active.push(["project", params.project]);
  if (params.from) active.push(["from", `From ${dateLabel(params.from, local)}`]);
  if (params.to) active.push(["to", `To ${dateLabel(params.to, local)}`]);
  const reset = feedHref(workspaceId);
  const clearSearch = feedHref(workspaceId, { ...params, search: undefined });

  return (
    <form className="filters" method="get" onSubmit={apply} role="search">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <div className="search-box">
        <button type="submit" aria-label="Search"><Search size={18} /></button>
        <input name="search" defaultValue={params.search} maxLength={300} placeholder="Search actions" aria-label="Search actions" />
        {params.search && <Link href={clearSearch} onNavigate={event => keepTimeline(clearSearch, event)}
          aria-label="Clear search"><X size={16} /></Link>}
      </div>
      <details ref={attachMenu} suppressHydrationWarning className="filter-menu" onToggle={event => {
        setOpen(event.currentTarget.open);
        if (event.currentTarget.open) void loadOptions();
        else setRangeError(false);
      }}
        onKeyDown={event => {
          if (event.key === "Escape") {
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }
        }}>
        <summary><SlidersHorizontal size={17} /> Filters {active.length > 0 && <b>{active.length}</b>}</summary>
        {open ? <div className="filter-grid">
          <AgentFilter choices={options?.agentChoices ?? []} params={params} selectedAgent={selectedAgent} />
          <label>Category<select name="category" defaultValue={params.category ?? ""}><option value="">All categories</option>{CATEGORIES.map(x => {
            const item = categoryPresentation(x);
            return <option key={x} value={x}>{item.emoji} {item.label}</option>;
          })}</select></label>
          <label>Status<select name="status" defaultValue={params.status ?? ""}><option value="">All statuses</option>{feedStatuses.map(x => <option key={x} value={x}>{statusLabel(x)}</option>)}</select></label>
          <label>System<select name="system" defaultValue={params.system ?? ""}><option value="">All systems</option>{choicesWithCurrent(options?.systems, params.system).map(x => <option key={x}>{x}</option>)}</select></label>
          <label>Project<select name="project" defaultValue={params.project ?? ""}><option value="">All projects</option>{choicesWithCurrent(options?.projects, params.project).map(x => <option key={x}>{x}</option>)}</select></label>
          <DateFilter name="from" value={params.from} />
          <DateFilter name="to" value={params.to} />
          {!options && <div role="status">{failed
            ? <button type="button" onClick={loadOptions}>Retry loading filter choices</button>
            : "Loading filter choices…"}</div>}
          {rangeError && <p role="alert">Choose an end date on or after the start date.</p>}
          <div className="filter-actions">
            <Link href={reset} onNavigate={event => {
              menu.current!.open = false;
              keepTimeline(reset, event);
            }}>Clear</Link>
            <button type="submit">Apply filters</button>
          </div>
        </div> : <>
          <span role="status">Loading filter choices…</span>
          {active.map(([key]) => <input key={key} type="hidden" name={key} value={params[key] ?? ""} />)}
          {params.grokBotName !== undefined && <input type="hidden" name="grokBotName" value={params.grokBotName} />}
        </>}
      </details>
      {!open && active.length > 0 && <div className="active-filters">
        {active.map(([key, label]) => {
          const agent = key === "agentId" || key === "agent";
          const href = feedHref(workspaceId, {
            ...params, [key]: undefined,
            ...(agent && { grokBotName: undefined }),
          });
          return <Link key={key} aria-label={`Remove ${agent ? "agent" : key} filter`} href={href} title={label}
            onNavigate={event => {
              if (navigateFromTimeline(href)) event.preventDefault();
              else window.scrollTo({ top: 0, behavior: "instant" });
            }}>
            <span>{label}</span><X size={14} />
          </Link>;
        })}
        <Link className="clear-filters" href={reset} onNavigate={event => keepTimeline(reset, event)}>Clear all filters</Link>
      </div>}
    </form>
  );
}
