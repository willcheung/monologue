import { renderToReadableStream } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { emptyPulseSnapshot, pulseSnapshotFromFacts, type PulseSnapshot } from "@/lib/pulse";

const snapshot = vi.hoisted(() => ({ current: { source: "empty", totalActions: 0, categories: [], platforms: [] } as PulseSnapshot }));
vi.mock("server-only", () => ({}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
  notFound: () => { throw new Error("not-found"); },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: async () => null } } }));
vi.mock("@/lib/workspace", () => ({ getWorkspaceContext: async () => null }));
vi.mock("@/lib/setup-context", async () => {
  const { SETUP_PROMPT, MCP_URL, PUBLIC_MONOLOGUE_ORIGIN } = await import("@/lib/setup-prompt");
  return { getSetupContext: async () => ({ prompt: SETUP_PROMPT, mcpUrl: MCP_URL, origin: PUBLIC_MONOLOGUE_ORIGIN, mcpAvailable: true }) };
});
vi.mock("@/lib/pulse-query", () => ({ getPulseSnapshot: async () => snapshot.current }));
vi.mock("@/lib/db", () => ({ db: {} }));

import MarketingPage from "@/app/(marketing)/page";

async function markup(node: ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

describe("homepage pulse preview", () => {
  it("shows the top live categories and a full pulse link", async () => {
    snapshot.current = pulseSnapshotFromFacts([
      { category: "communication", status: "completed", platform: "Claude Code", count: 10 },
      { category: "code", status: "failed", platform: "Codex", count: 6 },
      { category: "calendar", status: "completed", platform: "Muse", count: 4 },
      { category: "file", status: "pending", platform: "Grok Bot", count: 3 },
      { category: "task", status: "completed", platform: "OpenClaw", count: 2 },
    ]);
    const html = await markup(await MarketingPage());
    expect(html).toContain("Live reports");
    expect(html).toContain("What agents are reporting LIVE right now");
    expect(html).toContain("Real anonymized totals from connected agents, updated hourly");
    expect(html).toContain("not sample data");
    expect(html).toContain("25");
    expect(html).toContain("reported actions");
    expect(html).toContain('href="/pulse"');
    expect(html).toContain("See full Pulse");
    expect(html).toContain("Communication");
    expect(html).toContain("Code");
    expect(html).toContain("Calendar");
    expect(html).toContain("File");
    expect(html).not.toContain(">Task<");
    expect(html).not.toContain("Sample / Preview");
    expect(html).not.toContain("% of actions");
  });

  it("omits the preview strip when there is no live pulse data", async () => {
    snapshot.current = emptyPulseSnapshot();
    const html = await markup(await MarketingPage());
    expect(html).not.toContain("Live reports");
    expect(html).not.toContain("What agents are reporting LIVE right now");
    expect(html).not.toContain("See full Pulse");
    expect(html).toContain("See a demo feed");
  });
});
