"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useFeedRefresh } from "@/lib/use-feed-refresh";
import { RefreshCw } from "lucide-react";
import { feedFilters, feedHref } from "@/lib/feed-query";
import type { TimelineAction } from "./action-card";
import { FeedTimeline } from "./feed-timeline";

type Page = { actions: TimelineAction[]; nextCursor: string | null };

export function ScrollingFeed({ initialPage, workspaceId, queryString }: {
  initialPage: Page; workspaceId: string; queryString: string;
}) {
  const [older, setOlder] = useState<Page>({ actions: [], nextCursor: initialPage.nextCursor });
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const { refresh, refreshing } = useFeedRefresh(workspaceId);
  const query = new URLSearchParams(queryString);
  const filters = feedFilters(query);
  const request = useRef<AbortController | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const { nextCursor } = older;

  useEffect(() => () => request.current?.abort(), []);

  const loadMore = useCallback(async () => {
    if (!nextCursor || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setStatus("loading");
    const params = new URLSearchParams(queryString);
    params.set("workspaceId", workspaceId);
    params.set("cursor", nextCursor);
    try {
      const response = await fetch(`/api/feed?${params}`, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error("Could not load older actions");
      const page: Page = await response.json();
      if (controller.signal.aborted) return;
      setOlder(previous => ({ actions: [...previous.actions, ...page.actions], nextCursor: page.nextCursor }));
      setStatus("idle");
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    } finally {
      request.current = null;
    }
  }, [nextCursor, queryString, workspaceId]);

  useEffect(() => {
    const target = button.current;
    if (!target || !nextCursor || status !== "idle" || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void loadMore();
    }, { rootMargin: "0px 0px 240px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [nextCursor, status, loadMore]);

  const actions = [...initialPage.actions, ...older.actions];
  return <>
    <div className="feed-summary">
      <span role="status">{actions.length} {actions.length === 1 ? "action" : "actions"}{nextCursor ? " shown" : ""}</span>
      {actions.length > 0 && !filters.status && <Link href={feedHref(workspaceId, { ...filters, status: "attention" })}
        title="Show failed and pending actions">Needs attention</Link>}
      <form action="/feed" method="get" onSubmit={event => { event.preventDefault(); refresh(); }}>
        {Array.from(query, ([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        <button type="submit" disabled={refreshing}>
          <RefreshCw size={14} />{refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </form>
    </div>
    {actions.length > 0 && <FeedTimeline actions={actions} queryString={queryString} />}
    {nextCursor && <div className="feed-pagination">
      {status === "error" && <p role="alert">Older actions couldn’t load. Try again.</p>}
      <button className="secondary-button" type="button" ref={button} disabled={status === "loading"} onClick={loadMore}>
        {status === "loading" ? "Loading older actions…" : "Load older actions"}
      </button>
    </div>}
  </>;
}
