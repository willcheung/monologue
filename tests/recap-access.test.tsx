import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildActivitySnapshot } from "@/lib/activity";
import { buildWeeklyLedger } from "@/lib/ledger";

const fixtures = vi.hoisted(() => ({ context: vi.fn(), activity: vi.fn(), weekly: vi.fn(), agents: vi.fn(), share: vi.fn(), chart: vi.fn(), zone: "UTC" }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/workspace", () => ({ getWorkspaceContext: fixtures.context }));
vi.mock("@/lib/workspace-activity", () => ({ getWorkspaceActivity: fixtures.activity }));
vi.mock("@/lib/weekly-ledger", () => ({ getWeeklyLedger: fixtures.weekly }));
vi.mock("@/lib/agents", () => ({ listRecapAgents: fixtures.agents }));
vi.mock("@/lib/mcp-oauth", () => ({ mcpEnabled: () => true, mcpIssuer: () => "http://localhost:3101" }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-vercel-ip-timezone": fixtures.zone }) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); }, notFound: () => { throw new Error("not-found"); } }));
vi.mock("@/components/header", () => ({ Header: () => null }));
vi.mock("@/components/sketch-ledger-chart", () => ({ SketchLedgerChart: fixtures.chart }));
vi.mock("@/components/static-share-card", () => ({ StaticShareCard: fixtures.share }));
import RecapPage from "@/app/(product)/recap/page";

const context = (id: string) => ({ user: { id: "owner" }, role: "owner", workspace: { id, name: id, kind: "shared" } });
beforeEach(() => {
  vi.clearAllMocks(); fixtures.zone = "UTC";
  fixtures.context.mockImplementation(async id => context(id ?? "personal"));
  fixtures.activity.mockImplementation(async (_id, now, zone) => buildActivitySnapshot([], now, zone));
  fixtures.weekly.mockImplementation(async (_id, now, zone) => buildWeeklyLedger([], now, zone));
  fixtures.agents.mockResolvedValue([]);
});
describe("Recap server authorization", () => {
  it("keeps teammate labels and agent IDs out of the weekly export", async () => {
    const now = new Date("2026-11-04T20:15:00Z");
    const agents = ["Alex", "Maya"].map(person => ({
      id: "internal-" + person, name: "Scout", connectedByName: person, locked: false,
    }));
    const reports = agents.map(agent => ({
      occurredAt: now, status: "completed", agentId: agent.id, agentName: agent.name,
      system: "Files", category: "file",
    }));
    fixtures.agents.mockResolvedValueOnce(agents);
    fixtures.weekly.mockResolvedValueOnce(buildWeeklyLedger(reports, now));
    fixtures.activity.mockResolvedValueOnce(buildActivitySnapshot(reports, now));
    renderToStaticMarkup(await RecapPage({ searchParams: Promise.resolve({ workspaceId: "shared" }) }));
    expect(fixtures.chart.mock.calls[0][0].agents.map(({ name }: { name: string }) => name)).toEqual(["Scout · Alex", "Scout · Maya"]);
    const exported = fixtures.share.mock.calls.map(([props]) => props.data).find(data => data.kind === "recap");
    expect(exported.topAgent).toBe("Scout");
    expect(exported.agents).toEqual([{ key: 0, name: "Scout", count: 1 }, { key: 1, name: "Scout", count: 1 }]);
    expect(JSON.stringify(exported)).not.toMatch(/Alex|Maya|internal-/);
  });
  it("authorizes an explicit workspace even when another tab has changed the selected workspace", async () => {
    const html = renderToStaticMarkup(await RecapPage({ searchParams: Promise.resolve({ workspaceId: "shared" }) }));
    expect(fixtures.context.mock.calls).toEqual([["shared"]]);
    for (const query of [fixtures.activity, fixtures.weekly, fixtures.agents]) expect(query.mock.calls[0][0]).toBe("shared");
    expect(html).toContain("Your agents’ activity");
    expect(html).toContain("Copy setup instructions");
    expect(html).toContain("Morning email settings");
    expect(html).toContain("Use my agent to get this recap");
    expect(html).toContain("Ask your AI agent what changed and what needs your attention.");
    expect(html).not.toMatch(/The last 24 hours\.|My agents/);
  });
  it("opens the agent recap prompt from the workspace link", async () => {
    const html = renderToStaticMarkup(await RecapPage({ searchParams: Promise.resolve({ briefing: "weekly" }) }));
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("Close agent recap");
    expect(html).toContain("Copy briefing prompt");
  });
  it.each([false, true])("does not query activity for unauthenticated or inaccessible workspaces (signed in: %s)", async signedIn => {
    fixtures.context.mockImplementation(async id => signedIn && !id ? context("personal") : null);
    const page = RecapPage({ searchParams: Promise.resolve({ workspaceId: "inaccessible", briefing: "weekly" }) });
    await expect(page).rejects.toThrow(signedIn ? "not-found" :
      "redirect:/sign-in?next=" + encodeURIComponent("/recap?workspaceId=inaccessible&briefing=weekly"));
    for (const query of [fixtures.activity, fixtures.weekly, fixtures.agents]) expect(query).not.toHaveBeenCalled();
  });
  it("passes one capture time and a validated UTC fallback to both aggregates", async () => {
    fixtures.zone = "bad-zone";
    await RecapPage({ searchParams: Promise.resolve({}) });
    expect(fixtures.activity.mock.calls[0][1]).toBe(fixtures.weekly.mock.calls[0][1]);
    expect(fixtures.activity.mock.calls[0][2]).toBe("UTC");
  });
});
