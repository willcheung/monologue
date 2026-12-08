"use client";

import { Analytics } from "@vercel/analytics/next";

export function WebAnalytics() {
  return (
    <Analytics
      beforeSend={(event) => {
        const url = new URL(event.url);
        url.search = "";
        url.hash = "";
        if (/^\/agents\/[^/]+\/?$/.test(url.pathname)) {
          url.pathname = "/agents/[agentId]";
        }
        return { ...event, url: url.href };
      }}
    />
  );
}
