"use client";

import { useRouter } from "next/navigation";
import { useEffect, useTransition } from "react";

const CHECK_INTERVAL_MS = 3000;

export function feedPageHasActions(body: unknown) {
  if (!body || typeof body !== "object" || !("actions" in body)) return false;
  const actions = (body as { actions: unknown }).actions;
  return Array.isArray(actions) && actions.length > 0;
}

// The feed has no separate live channel. While it is waiting, reuse GET /api/feed
// and the same router.refresh() the rest of the product uses to pick up the first report.
export function FeedArrival({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  useEffect(() => {
    let stopped = false;
    async function look() {
      if (stopped || document.hidden) return;
      try {
        const response = await fetch(`/api/feed?${new URLSearchParams({ workspaceId })}`, { cache: "no-store" });
        if (!response.ok || stopped) return;
        if (feedPageHasActions(await response.json()) && !stopped) startTransition(() => router.refresh());
      } catch {
        // The next check tries again. A failed read does not change the waiting state.
      }
    }
    void look();
    const timer = window.setInterval(() => void look(), CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [router, startTransition, workspaceId]);
  return null;
}
