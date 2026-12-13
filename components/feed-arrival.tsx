"use client";

import { useEffect } from "react";
import { useFeedRefresh } from "@/lib/use-feed-refresh";

const CHECK_INTERVAL_MS = 3000;

export function feedPageHasActions(body: unknown) {
  if (!body || typeof body !== "object" || !("actions" in body)) return false;
  const actions = (body as { actions: unknown }).actions;
  return Array.isArray(actions) && actions.length > 0;
}

// The feed has no separate live channel. While it is waiting, reuse GET /api/feed
// and the same router.refresh() the rest of the product uses to pick up the first report.
export function FeedArrival({ workspaceId }: { workspaceId: string }) {
  const { refresh } = useFeedRefresh(workspaceId);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function look() {
      if (pending || controller.signal.aborted || document.hidden) return;
      pending = true;
      try {
        const response = await fetch(`/api/feed?${new URLSearchParams({ workspaceId })}`, {
          cache: "no-store", signal: controller.signal,
        });
        if (!response.ok || controller.signal.aborted) return;
        if (feedPageHasActions(await response.json()) && !controller.signal.aborted) refresh();
      } catch {
        // The next check tries again. A failed read does not change the waiting state.
      } finally {
        pending = false;
      }
    }
    void look();
    const timer = window.setInterval(() => void look(), CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [refresh, workspaceId]);
  return null;
}
