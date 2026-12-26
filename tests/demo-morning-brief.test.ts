import { describe, expect, it } from "vitest";
import { DEMO_FEED_ACTIONS, demoMorningBrief } from "@/lib/demo-feed";

describe("demo morning brief", () => {
  it("builds a sample brief from the fixture, including failed, pending, and one silent agent", () => {
    const brief = demoMorningBrief();
    const failed = DEMO_FEED_ACTIONS.filter(action => action.status === "failed");
    const pending = DEMO_FEED_ACTIONS.filter(action => action.status === "pending");
    const completed = DEMO_FEED_ACTIONS.filter(action => action.status === "completed");

    expect(failed).toHaveLength(3);
    expect(pending).toHaveLength(3);
    expect(brief.failed.map(item => item.id)).toEqual(failed.map(action => action.id));
    expect(brief.waiting.map(item => item.id)).toEqual(pending.map(action => action.id));
    expect(brief.needsYou).toEqual([]);
    expect(brief.doneCount).toBe(completed.length);
    expect(brief.done.reduce((sum, group) => sum + group.count, 0)).toBe(completed.length);
    expect(brief.doneItems.map(item => item.id)).toEqual(completed.map(action => action.id));
    expect(brief.hasntReported).toEqual([
      expect.objectContaining({
        agentId: "demo-nightly-backup",
        agentName: "Nightly backup bot",
        message: expect.stringMatching(/^Nightly backup bot hasn't reported/),
      }),
    ]);
    expect(brief.hasntReported[0]?.message).not.toMatch(/didn't run/);
    expect(brief.reportedAmounts).toEqual([]);
    expect(brief.timeZone).toBe("UTC");
  });
});
