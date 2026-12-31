import { describe, expect, it } from "vitest";
import { buildActionWhere } from "@/lib/actions";
import { feedFilters, feedHref, feedQuery } from "@/lib/feed-query";

describe("feed query filters", () => {
  it("keeps agent, completed status, and overnight from bounds used by morning-brief drill-down", () => {
    const params = new URLSearchParams({
      workspaceId: "ws-1",
      agentId: "ceo",
      status: "completed",
      from: "2026-12-15T18:00:00.000Z",
    });
    expect(feedFilters(params)).toEqual({
      agentId: "ceo",
      status: "completed",
      from: "2026-12-15T18:00:00.000Z",
    });
    expect(feedQuery("ws-1", feedFilters(params)).toString()).toBe(
      "workspaceId=ws-1&agentId=ceo&status=completed&from=2026-12-15T18%3A00%3A00.000Z",
    );
    expect(feedHref("ws-1", { agent: "Distribution Desk", status: "completed", from: "2026-12-15T18:00:00.000Z" })).toBe(
      "/feed?workspaceId=ws-1&agent=Distribution+Desk&status=completed&from=2026-12-15T18%3A00%3A00.000Z",
    );
  });

  it("drops unknown statuses and prefers agentId over a stale display name", () => {
    expect(feedFilters(new URLSearchParams({ status: "done", agentId: "ceo", agent: "Old name" }))).toEqual({
      agentId: "ceo",
    });
  });

  it("round-trips a sub-bot name or its unnamed group only with an agent identity", () => {
    for (const grokBotName of ["@willcheung X Distribution", ""]) {
      const filters = { agentId: "shared-grok", grokBotName, status: "completed" };
      expect(feedFilters(feedQuery("ws-1", filters))).toEqual(filters);
    }
    expect(feedFilters(new URLSearchParams({ grokBotName: "Monologue CEO" }))).toEqual({});
  });

  it("narrows the action query to one agent's completed overnight reports", () => {
    expect(buildActionWhere({
      agentId: "ceo",
      status: "completed",
      from: "2026-12-15T18:00:00.000Z",
    }, "ws-1")).toMatchObject({
      workspaceId: "ws-1",
      agentId: "ceo",
      status: "completed",
      occurredAt: { gte: new Date("2026-12-15T18:00:00.000Z") },
    });
  });
});
