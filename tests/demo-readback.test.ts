import { describe, expect, it } from "vitest";
import { DEMO_FEED_ACTIONS } from "@/lib/demo-feed";
import { READBACK_LEAD, demoFeedReadback, type ReadbackReport } from "@/lib/demo-readback";

const METADATA_ONLY = ["health check", "maxRetries", "mail service", "9:30", "10:00 AM", "Thursday delivery", "The calendar kept the call"];

function report(overrides: Partial<ReadbackReport> & Pick<ReadbackReport, "summary" | "status">): ReadbackReport {
  return { agentName: "Ada · Helper", occurredAt: "2026-03-18T12:00:00.000Z", ...overrides };
}

describe("Sample feed read-back", () => {
  it("answers the fixture from reported names, summaries, and statuses", () => {
    const readback = demoFeedReadback(DEMO_FEED_ACTIONS);
    expect(readback.lead).toBe(READBACK_LEAD);
    expect(readback.question).toBe("What did my agents do on March 18?");
    expect(readback.answer).toBe([
      "Sam, Ivy, and Casey reported 12 actions, including “Replied to the shipping delay with a Friday delivery”.",
      "Three failed: “Moved the vendor call off the standup”, “Deployed the billing retry fix”, and “Sent the signed contract to legal”.",
      "Three are still pending: “Queued tomorrow's design-partner follow-up”, “Held the studio for Friday's demo”, and “Requested review on the empty-state pull request”.",
    ].join(" "));
    expect(readback.brief).toBe([
      "Sam, Ivy, and Casey reported 12 actions, including “Replied to the shipping delay with a Friday delivery”.",
      "Three failed, including “Moved the vendor call off the standup”.",
      "Three are still pending, including “Queued tomorrow's design-partner follow-up”.",
    ].join(" "));
    expect(readback.brief.length).toBeLessThan(readback.answer.length);
    for (const hidden of METADATA_ONLY) {
      expect(readback.answer).not.toContain(hidden);
      expect(readback.brief).not.toContain(hidden);
    }
  });

  it("follows summary and status changes instead of a fixed script", () => {
    const sent = demoFeedReadback([report({ summary: "Sent the note.", status: "completed" })]);
    expect(sent.question).toBe("What did my agents do on March 18?");
    expect(sent.answer).toBe("Ada reported 1 action, including “Sent the note”.");
    const replaced = demoFeedReadback([report({ summary: "Sent the other note.", status: "failed" })]);
    expect(replaced.answer).toBe("Ada reported 1 action. One failed: “Sent the other note”.");
    expect(replaced.answer).not.toContain("Sent the note");
    const pending = demoFeedReadback([report({ agentName: "Bo", summary: "Queued the follow-up.", status: "pending", occurredAt: "2026-04-02T08:00:00.000Z" })]);
    expect(pending.question).toBe("What did my agents do on April 2?");
    expect(pending.answer).toBe("Bo reported 1 action. One is still pending: “Queued the follow-up”.");
    expect(pending.brief).toBe(pending.answer);
  });

  it("does not invent a single day when reports span more than one", () => {
    const readback = demoFeedReadback([
      report({ summary: "Booked the review.", status: "completed", occurredAt: "2026-03-18T08:00:00.000Z" }),
      report({ agentName: "Bo · Scheduler", summary: "Moved the call.", status: "failed", occurredAt: "2026-03-19T09:00:00.000Z" }),
    ]);
    expect(readback.question).toBe("What did my agents do?");
    expect(readback.answer).toContain("Ada and Bo reported 2 actions");
    expect(readback.answer).toContain("One failed: “Moved the call”.");
  });

  it("says when nothing was reported", () => {
    expect(demoFeedReadback([]).answer).toBe("Nothing was reported.");
    expect(demoFeedReadback([]).question).toBe("What did my agents do?");
  });

  it("keeps colliding short names distinguishable", () => {
    const readback = demoFeedReadback([
      report({ agentName: "Sam · Scheduler", summary: "Booked the room.", status: "completed", occurredAt: "2026-03-18T08:00:00.000Z" }),
      report({ agentName: "Sam · Support", summary: "Sent the receipt.", status: "completed", occurredAt: "2026-03-18T09:00:00.000Z" }),
    ]);
    expect(readback.answer).toContain("Sam · Scheduler and Sam · Support reported 2 actions");
  });
});
