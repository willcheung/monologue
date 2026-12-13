"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

export function useBrowserTime() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

// Even en-US UTC punctuation varies by browser and ICU version. Keep initial
// markup deterministic, then use the browser's local formatter after hydration.
export function utcTimeLabel(date: Date) {
  const hour = date.getUTCHours();
  return `${hour % 12 || 12}:${String(date.getUTCMinutes()).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

export function utcTimestamp(date: Date) {
  return `${date.toISOString().slice(0, 10)} · ${utcTimeLabel(date)} UTC`;
}
