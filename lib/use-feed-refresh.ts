"use client";

import { useCallback, useTransition } from "react";
import { useRouter } from "next/navigation";
import { feedFilters, feedHref } from "./feed-query";

// An unqualified /feed was resolved from a cookie that another tab can change.
export function useFeedRefresh(workspaceId: string) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const refresh = useCallback(() => {
    const query = new URLSearchParams(window.location.search);
    startTransition(() => {
      if (query.get("workspaceId") === workspaceId) router.refresh();
      else router.replace(feedHref(workspaceId, feedFilters(query)), { scroll: false });
    });
  }, [router, startTransition, workspaceId]);
  return { refresh, refreshing };
}
