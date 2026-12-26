import { describe, expect, it } from "vitest";
import { formatSilenceSince, isAgentOverdue, mostRecentDailyDeadline, silenceMessage } from "@/lib/silence-watchdog";

const createdAt = new Date("2026-12-01T00:00:00Z");

function agent(overrides: Record<string, unknown> = {}) {
  return {
    expectedEveryHours: 24,
    expectedByHour: 9,
    graceMinutes: 60,
    watchTimeZone: "America/Los_Angeles",
    silencedAt: null,
    createdAt,
    ...overrides,
  };
}

describe("silence watchdog", () => {
  it("uses the most recent local daily deadline plus grace", () => {
    const now = new Date("2026-12-16T18:10:00Z"); // 10:10am PT
    expect(mostRecentDailyDeadline(now, "America/Los_Angeles", 9).toISOString()).toBe("2026-12-16T17:00:00.000Z");
    expect(isAgentOverdue({
      agent: agent(),
      lastReportedAt: new Date("2026-12-15T10:10:00Z"), // Tue 2:10am PT
      now,
    })).toBe(true);
    expect(silenceMessage("Nightly research", new Date("2026-12-15T10:10:00Z"), "America/Los_Angeles"))
      .toBe("Nightly research hasn't reported since Tue 2:10am PT");
    expect(isAgentOverdue({
      agent: agent(),
      lastReportedAt: new Date("2026-12-16T17:30:00Z"),
      now,
    })).toBe(false);
  });

  it("stays quiet during the grace window and after a report that met the deadline", () => {
    expect(isAgentOverdue({
      agent: agent(),
      lastReportedAt: new Date("2026-12-15T18:00:00Z"),
      now: new Date("2026-12-16T17:30:00Z"), // 9:30am PT, still in grace
    })).toBe(false);
    expect(isAgentOverdue({
      agent: agent(),
      lastReportedAt: new Date("2026-12-15T18:00:00Z"),
      now: new Date("2026-12-16T16:30:00Z"), // 8:30am PT, yesterday's 10am PT report met yesterday's deadline
    })).toBe(false);
    expect(isAgentOverdue({
      agent: agent(),
      lastReportedAt: new Date("2026-12-15T10:10:00Z"),
      now: new Date("2026-12-16T16:30:00Z"),
    })).toBe(true);
  });

  it("uses a rolling window for every-N-hours schedules", () => {
    const watched = agent({ expectedEveryHours: 6, expectedByHour: null, graceMinutes: 30 });
    const now = new Date("2026-12-16T18:00:00Z");
    expect(isAgentOverdue({ agent: watched, lastReportedAt: new Date("2026-12-16T11:29:00Z"), now })).toBe(true);
    expect(isAgentOverdue({ agent: watched, lastReportedAt: new Date("2026-12-16T11:31:00Z"), now })).toBe(false);
  });

  it("does not false-alarm a brand-new watched agent with no reports", () => {
    const now = new Date("2026-12-16T18:10:00Z");
    expect(isAgentOverdue({
      agent: agent({ createdAt: new Date("2026-12-16T18:05:00Z") }),
      lastReportedAt: null,
      now,
    })).toBe(false);
    expect(isAgentOverdue({
      agent: agent({ createdAt: new Date("2026-12-14T18:00:00Z") }),
      lastReportedAt: null,
      now,
    })).toBe(true);
    expect(silenceMessage("Scout", null, "UTC")).toBe("Scout hasn't reported yet");
  });

  it("honors IANA zones and DST boundaries", () => {
    const spring = new Date("2026-03-08T17:30:00Z"); // 10:30am PDT after spring forward
    expect(mostRecentDailyDeadline(spring, "America/Los_Angeles", 9).toISOString()).toBe("2026-03-08T16:00:00.000Z");
    expect(isAgentOverdue({
      agent: agent(),
      lastReportedAt: new Date("2026-03-07T17:10:00Z"),
      now: spring,
    })).toBe(true);

    const fall = new Date("2026-11-01T18:30:00Z"); // 10:30am PST after fall back
    expect(mostRecentDailyDeadline(fall, "America/Los_Angeles", 9).toISOString()).toBe("2026-11-01T17:00:00.000Z");
    expect(isAgentOverdue({
      agent: agent(),
      lastReportedAt: new Date("2026-11-01T17:20:00Z"),
      now: fall,
    })).toBe(false);
    expect(formatSilenceSince(new Date("2026-11-01T17:20:00Z"), "America/Los_Angeles")).toBe("Sun 9:20am PT");
  });

  it("falls back from an invalid watch zone to the workspace zone, then UTC", () => {
    const now = new Date("2026-12-16T15:10:00Z"); // 10:10am ET
    expect(isAgentOverdue({
      agent: agent({ watchTimeZone: "Not/AZone" }),
      lastReportedAt: new Date("2026-12-15T14:10:00Z"),
      now,
      workspaceTimeZone: "America/New_York",
    })).toBe(true);
  });

  it("excludes paused watches, unwatched agents, and billing-locked agents", () => {
    const now = new Date("2026-12-16T18:10:00Z");
    const lastReportedAt = new Date("2026-12-14T18:00:00Z");
    expect(isAgentOverdue({ agent: agent({ silencedAt: now }), lastReportedAt, now })).toBe(false);
    expect(isAgentOverdue({ agent: agent({ expectedEveryHours: null }), lastReportedAt, now })).toBe(false);
    expect(isAgentOverdue({ agent: agent(), lastReportedAt, now, billingLocked: true })).toBe(false);
  });
});
