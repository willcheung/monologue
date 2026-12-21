import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { feedPageHasActions } from "@/components/feed-arrival";

const fixtures = vi.hoisted(() => ({ context: vi.fn(), feed: vi.fn(), connections: vi.fn(), detail: vi.fn(), cloud: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
  notFound: () => { throw new Error("not-found"); },
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/components/header", () => ({ Header: () => null }));
vi.mock("@/components/filters", () => ({ Filters: () => <form data-feed-filters="" role="search">Filters</form> }));
vi.mock("@/components/action-detail", () => ({ ActionDetail: () => null }));
vi.mock("@/components/scrolling-feed", () => ({
  ScrollingFeed: ({ initialPage }: { initialPage: { actions: { id: string; summary: string }[] } }) =>
    <div>{initialPage.actions.map(action => <p key={action.id}>{action.summary}</p>)}</div>,
}));
vi.mock("@/components/morning-brief", () => ({ MorningBriefPanel: () => <section aria-label="Morning brief">Morning brief</section> }));
vi.mock("@/lib/workspace", () => ({ getWorkspaceContext: fixtures.context }));
vi.mock("@/lib/feed-page", async () => {
  const actual = await vi.importActual<typeof import("@/lib/feed-page")>("@/lib/feed-page");
  return { ...actual, listFeedPage: fixtures.feed };
});
vi.mock("@/lib/feed-readiness", () => ({ listReportingConnections: fixtures.connections }));
vi.mock("@/lib/db", () => ({ db: {
  action: { findFirst: fixtures.detail, findMany: async () => [], groupBy: async () => [] },
  agent: { findMany: async () => [] },
  workspaceReportSettings: { findUnique: async () => null },
} }));
vi.mock("@/lib/runtime", () => ({ isCloudMode: fixtures.cloud, isWorkspaceDev: () => false }));
vi.mock("@/lib/mcp-oauth", () => ({ mcpIssuer: () => "https://preview.example.test", mcpEnabled: () => true }));
import FeedPage from "@/app/(product)/feed/page";

const emptyPage = { actions: [], nextCursor: null };
beforeEach(() => {
  vi.clearAllMocks();
  fixtures.cloud.mockReturnValue(true);
  fixtures.context.mockImplementation(async (id?: string) => id === "missing" ? null : {
    user: { id: "owner" }, workspace: { id: id ?? "personal", name: "Personal", kind: "personal" }, role: "owner", workspaces: [],
  });
  fixtures.feed.mockResolvedValue(emptyPage);
  fixtures.connections.mockResolvedValue([]);
  fixtures.detail.mockResolvedValue(null);
});

describe("feed readiness states", () => {
  it("shows the 3-step setup guide when the workspace has no live connection", async () => {
    const html = renderToStaticMarkup(await FeedPage({ searchParams: Promise.resolve({}) }));
    expect(fixtures.connections).toHaveBeenCalledWith("personal");
    expect(html).toContain("Connect an agent");
    expect(html).toContain("Copy setup instructions");
    expect(html).toContain("Paste into Claude Code");
    expect(html).toContain("Approve the MCP connection");
    expect(html).toContain("Confirm it’s ready");
    expect(html).not.toContain("data-feed-filters");
    expect(html).not.toContain("Waiting for the first report");
  });

  it("leads with the MCP prompt when any connection is already MCP", async () => {
    fixtures.connections.mockResolvedValue([{ name: "Scout", kind: "rest" }, { name: "Claude Code", kind: "mcp" }]);
    const html = renderToStaticMarkup(await FeedPage({ searchParams: Promise.resolve({ workspaceId: "studio" }) }));
    expect(fixtures.connections).toHaveBeenCalledWith("studio");
    expect(html).toContain("data-feed-filters");
    expect(html).toContain("Waiting for the first report");
    expect(html).toContain("Scout and Claude Code are connected. Nothing has been reported yet.");
    expect(html).toContain("report_action");
    expect(html).toContain("Copy prompt");
    expect(html).not.toContain("Using an API key instead?");
    expect(html).not.toContain("$MONOLOGUE_API_KEY");
    expect(html).not.toContain("Connect an agent");
    expect(html).not.toContain("mlg_live_");
  });

  it("keeps the REST example collapsed when the only connection is an API key", async () => {
    fixtures.connections.mockResolvedValue([{ name: "Scout", kind: "rest" }]);
    const html = renderToStaticMarkup(await FeedPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Paste this into Scout");
    expect(html).toContain("report_action");
    expect(html).toContain("Copy prompt");
    expect(html).toContain('href="/developers"');
    expect(html).toContain("Connect over MCP");
    expect(html).toContain("<details class=\"feed-waiting-key\"><summary>Using an API key instead?</summary>");
    expect(html).not.toContain("<details open");
    expect(html).toContain("https://preview.example.test/api/actions");
    expect(html).toContain("$MONOLOGUE_API_KEY");
    expect(html).toContain("Copy test call");
    expect(html).not.toContain("Connect an agent");
  });

  it("offers the report_action prompt when the only connection is MCP", async () => {
    fixtures.connections.mockResolvedValue([{ name: "Claude Code", kind: "mcp" }]);
    const html = renderToStaticMarkup(await FeedPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Paste this into Claude Code");
    expect(html).toContain("report_action");
    expect(html).toContain("Copy prompt");
    expect(html).not.toContain("Using an API key instead?");
    expect(html).not.toContain("Connect over MCP");
    expect(html).not.toContain("Copy test call");
    expect(html).not.toContain("$MONOLOGUE_API_KEY");
    expect(html).not.toContain("Connect an agent");
  });

  it("shows the normal feed as soon as an action exists, without asking who is connected", async () => {
    fixtures.feed.mockResolvedValue({ actions: [{ id: "action-1", summary: "Pushed the homepage." }], nextCursor: null });
    const html = renderToStaticMarkup(await FeedPage({ searchParams: Promise.resolve({}) }));
    expect(fixtures.connections).not.toHaveBeenCalled();
    expect(html).toContain("data-feed-filters");
    expect(html).toContain("Pushed the homepage.");
    expect(html).toContain("Morning brief");
    expect(html).not.toContain("Waiting for the first report");
    expect(html).not.toContain("Connect an agent");
    expect(html).not.toContain("Paste into Claude Code");
  });

  it("keeps a filtered empty feed on the no-match state even when a connection exists", async () => {
    fixtures.connections.mockResolvedValue([{ name: "Scout", kind: "rest" }]);
    const html = renderToStaticMarkup(await FeedPage({ searchParams: Promise.resolve({ search: "nothing-matches" }) }));
    expect(fixtures.connections).not.toHaveBeenCalled();
    expect(html).toContain("data-feed-filters");
    expect(html).toContain("No matching actions");
    expect(html).not.toContain("Waiting for the first report");
    expect(html).not.toContain("Paste into Claude Code");
  });
});

describe("feed arrival check", () => {
  it("refreshes only when the existing feed response already contains an action", () => {
    expect(feedPageHasActions(null)).toBe(false);
    expect(feedPageHasActions({ error: "Workspace unavailable." })).toBe(false);
    expect(feedPageHasActions({ actions: [] })).toBe(false);
    expect(feedPageHasActions({ actions: [{ id: "action-1" }] })).toBe(true);
  });
});

