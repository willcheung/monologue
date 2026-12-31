"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function scrollToTimeline(target = document.getElementById("timeline")) {
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}

export function TimelineTarget({ queryString, children }: { queryString: string; children: ReactNode }) {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.location.hash === "#timeline") scrollToTimeline(target.current);
  }, [queryString]);

  return <div id="timeline" aria-label="Timeline" role="region" tabIndex={-1} ref={target}>{children}</div>;
}
