"use client";

import { useRef, useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import Link from "next/link";
import { CATEGORIES, STATUSES, categoryPresentation } from "@/lib/constants";

type Options = { agents: string[]; systems: string[]; projects: string[] };
type Params = Record<string, string | undefined>;

function DateFilter({ name, value }: { name: "from" | "to"; value?: string }) {
  const [edited, setEdited] = useState(false);
  const exactTime = value?.includes("T") && !edited;
  return <label>{name === "from" ? "From" : "To"}
    <input type="date" name={exactTime ? undefined : name} defaultValue={value?.slice(0, 10)} onChange={() => setEdited(true)} />
    {exactTime && <input type="hidden" name={name} value={value} />}
  </label>;
}

export function Filters({ workspaceId, params, basePath = "/feed" }: { workspaceId: string; params: Params; basePath?: string }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  async function loadOptions() {
    if (options || pending.current) return;
    pending.current = true;
    setFailed(false);
    try {
      const query = new URLSearchParams({ workspaceId, view: "filters" });
      const response = await fetch(`/api/feed?${query}`);
      if (!response.ok) throw new Error("Could not load filter choices");
      setOptions(await response.json());
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
    }
  }
  // Keep active values selectable while the workspace choices are loading.
  const agents = options?.agents ?? (params.agent ? [params.agent] : []);
  const systems = options?.systems ?? (params.system ? [params.system] : []);
  const projects = options?.projects ?? (params.project ? [params.project] : []);
  const activeCount = ["agent", "category", "status", "system", "project", "from", "to"].filter((key) => params[key]).length;
  return (
    <form className="filters" method="get">
      {params.workspaceId && <input type="hidden" name="workspaceId" value={params.workspaceId} />}
      {params.agentId && <input type="hidden" name="agentId" value={params.agentId} />}
      <div className="search-box">
        <Search size={18} />
        <input name="search" defaultValue={params.search} maxLength={300} placeholder="Search actions, agents, systems…" aria-label="Search actions" />
        {params.search && <Link href={basePath} aria-label="Clear search"><X size={16} /></Link>}
      </div>
      <details className="filter-menu" onToggle={event => { if (event.currentTarget.open) void loadOptions(); }}>
        <summary><SlidersHorizontal size={17} /> Filters {activeCount > 0 && <b>{activeCount}</b>}</summary>
        <div className="filter-grid">
          <label>Agent<select name="agent" defaultValue={params.agent ?? ""}><option value="">All agents</option>{agents.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Category<select name="category" defaultValue={params.category ?? ""}><option value="">All categories</option>{CATEGORIES.map((x) => { const item = categoryPresentation(x); return <option key={x} value={x}>{item.emoji} {item.label}</option>; })}</select></label>
          <label>System<select name="system" defaultValue={params.system ?? ""}><option value="">All systems</option>{systems.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Project<select name="project" defaultValue={params.project ?? ""}><option value="">All projects</option>{projects.map(x => <option key={x}>{x}</option>)}</select></label>
          <label>Status<select name="status" defaultValue={params.status ?? ""}><option value="">All statuses</option>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select></label>
          <DateFilter name="from" value={params.from} />
          <DateFilter name="to" value={params.to} />
          {!options && <div role="status">{failed
            ? <button type="button" onClick={loadOptions}>Retry loading filter choices</button>
            : "Loading filter choices…"}</div>}
          <div className="filter-actions"><button type="submit">Apply filters</button><Link href={basePath}>Clear</Link></div>
        </div>
      </details>
    </form>
  );
}
