import { describe, expect, it } from "vitest";
import { groupMorningBrief, isQuietMorningBrief, morningBriefOpenCount, morningBriefOlderOpenCount, morningBriefOvernightOpenCount, morningBriefSince, splitOpenBriefItems } from "@/lib/morning-brief";
import { isOpenItem } from "@/lib/constants";

const agent = { name: "Codex", displayName: null };

function row(overrides: Record<string, unknown>) {
  return {
    id: "a1", agentId: "agent-1", agentName: "Codex", agent, summary: "Did a thing", status: "pending",
    attention: null, triageState: null, system: "Email", url: "https://example.test/receipt",
    occurredAt: new Date("2026-12-20T08:00:00Z"), triagedAt: null, reportedByUser: null,
    ...overrides,
  };
}

describe("morning brief grouping", () => {
  it("starts the overnight window at 6 PM yesterday in the requested zone", () => {
    const now = new Date("2026-12-20T15:00:00Z");
    expect(morningBriefSince(now, "UTC").toISOString()).toBe("2026-12-19T18:00:00.000Z");
    expect(morningBriefSince(now, "America/Los_Angeles").toISOString()).toBe("2026-12-20T02:00:00.000Z");
  });

  it("groups open items and excludes triaged reports regardless of when they were triaged", () => {
    const since = new Date("2026-12-19T18:00:00Z");
    const brief = groupMorningBrief({
      since, timeZone: "UTC",
      openItems: [
        row({ id: "needs", attention: "needs_you", summary: "Approve the refund" }),
        row({ id: "fail", status: "failed", summary: "Send failed" }),
        row({ id: "wait", summary: "Settlement pending" }),
        row({ id: "cleared", status: "failed", triageState: "dismissed", triagedAt: new Date("2026-12-20T09:00:00Z"), summary: "Already dismissed" }),
        row({ id: "old", status: "failed", triageState: "resolved", triagedAt: new Date("2026-12-18T09:00:00Z"), summary: "Cleared earlier" }),
      ],
      completed: [
        row({ id: "done-1", status: "completed", summary: "Pushed the overnight fix", occurredAt: new Date("2026-12-20T08:00:00Z") }),
        row({ id: "done-2", status: "completed", summary: "Opened the follow-up PR", occurredAt: new Date("2026-12-20T07:00:00Z") }),
        row({ id: "done-3", agentId: "agent-2", agentName: "Maya", agent: { name: "Maya", displayName: null }, status: "completed", summary: "Sent the receipt", occurredAt: new Date("2026-12-20T06:00:00Z") }),
      ],
      amounts: [
        { value: 79, currency: null }, { value: 79, currency: "" }, { value: 79, currency: "  " }, { value: 79, currency: "123" },
        { value: 79, currency: "USD" }, { value: 2.5, currency: "usd" }, { value: 79, currency: "EUR" },
      ],
    });
    expect(brief.needsYou.map(item => item.id)).toEqual(["needs"]);
    expect(brief.failed.map(item => item.id)).toEqual(["fail"]);
    expect(brief.waiting.map(item => item.id)).toEqual(["wait"]);
    expect(morningBriefOpenCount(brief)).toBe(3);
    expect(brief.hasntReported).toEqual([]);
    expect(brief.done).toEqual([
      { agentId: "agent-1", agentName: "Codex", count: 2 },
      { agentId: "agent-2", agentName: "Maya", count: 1 },
    ]);
    expect(brief.doneItems.map(item => item.summary)).toEqual([
      "Pushed the overnight fix",
      "Opened the follow-up PR",
      "Sent the receipt",
    ]);
    expect(brief.reportedAmounts).toEqual([
      { currency: "EUR", total: 79, label: "€79.00" },
      { currency: "USD", total: 81.5, label: "$81.50" },
    ]);
    expect(isOpenItem({ status: "failed", triageState: "dismissed" })).toBe(false);
    expect(isOpenItem({ status: "pending", triageState: null })).toBe(true);
  });

  it("splits overnight open items from older untriaged backlog and still treats older-only mornings as sendable", () => {
    const since = new Date("2026-12-19T18:00:00Z");
    const brief = groupMorningBrief({
      since, timeZone: "UTC",
      openItems: [
        row({ id: "new-fail", status: "failed", summary: "Send failed overnight", occurredAt: new Date("2026-12-20T08:00:00Z") }),
        row({ id: "old-fail", status: "failed", summary: "Old untriaged failure", occurredAt: new Date("2026-10-03T12:00:00Z") }),
        row({ id: "old-wait", summary: "Old waiting item", occurredAt: new Date("2026-12-18T12:00:00Z") }),
        row({ id: "cleared", status: "failed", triageState: "dismissed", triagedAt: new Date("2026-12-20T09:00:00Z"), summary: "Already dismissed", occurredAt: new Date("2026-12-20T07:00:00Z") }),
      ],
      completed: [],
      amounts: [],
    });
    expect(splitOpenBriefItems(brief.failed, brief.since).overnight.map(item => item.id)).toEqual(["new-fail"]);
    expect(splitOpenBriefItems(brief.failed, brief.since).older.map(item => item.id)).toEqual(["old-fail"]);
    expect(splitOpenBriefItems(brief.waiting, brief.since).older.map(item => item.id)).toEqual(["old-wait"]);
    expect(morningBriefOvernightOpenCount(brief)).toBe(1);
    expect(morningBriefOlderOpenCount(brief)).toBe(2);
    expect(isQuietMorningBrief(brief)).toBe(false);
    expect(isQuietMorningBrief({ ...brief, failed: [], waiting: [], needsYou: [], doneCount: 0, hasntReported: [] })).toBe(true);
  });

  it("groups historical Grok reports by name within the shared agent and keeps dedicated profiles together", () => {
    const grok = { name: "Grok Bot", displayName: null };
    const completed = (id: string, grokBotName: string | null, overrides = {}) => row({
      id, agent: grok, agentId: "shared", status: "completed", metadata: { grokBotName }, ...overrides,
    });
    const profile = { agentId: "profile", agent: { ...grok, displayName: "Current name", grokBotIdentity: "fixture" } };
    const brief = groupMorningBrief({
      since: new Date("2026-12-19T18:00:00Z"), timeZone: "UTC", openItems: [], amounts: [],
      completed: [completed("a", " Monologue CEO "), completed("b", "Monologue CEO"), completed("c", "Billion"),
        completed("d", null), completed("e", "Previous name", profile), completed("f", null, profile)],
    });
    expect(brief.done).toEqual([
      { agentId: "profile", agentName: "Current name", count: 2 },
      { agentId: "shared", agentName: "Monologue CEO", grokBotName: "Monologue CEO", count: 2 },
      { agentId: "shared", agentName: "Billion", grokBotName: "Billion", count: 1 },
      { agentId: "shared", agentName: "Grok Bot", grokBotName: "", count: 1 },
    ]);
  });

  it("builds an empty quiet brief when a workspace has no reports or watched agents", () => {
    const since = new Date("2026-12-19T18:00:00Z");
    const brief = groupMorningBrief({ since, timeZone: "UTC", openItems: [], completed: [], amounts: [] });
    expect(brief).toMatchObject({
      needsYou: [], failed: [], waiting: [], hasntReported: [], done: [], doneItems: [], doneCount: 0, reportedAmounts: [],
    });
    expect(isQuietMorningBrief(brief)).toBe(true);
  });

  it("disambiguates Done rows for same-named agents and sub-bots", () => {
    const since = new Date("2026-12-19T18:00:00Z");
    const brief = groupMorningBrief({
      since, timeZone: "UTC", openItems: [], amounts: [],
      completed: [
        row({ id: "one", agentId: "first", agent: { name: "Scout", displayName: null }, reportedByUser: { name: "Alex" }, status: "completed" }),
        row({ id: "two", agentId: "second", agentName: "Cursor", reportedByUser: { name: "Maya" }, status: "completed", metadata: { grokBotName: "Scout" } }),
      ],
    });
    expect(brief.done.map(group => [group.agentId, group.label])).toEqual([
      ["first", "Scout · Alex"], ["second", "Scout · Maya"],
    ]);
  });
});
