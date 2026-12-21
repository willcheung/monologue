import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { buildMorningBriefEmail, morningBriefSubject, sendMorningBriefEmail } from "@/lib/morning-email";
import type { MorningBrief } from "@/lib/morning-brief";

const brief: MorningBrief = {
  since: "2026-12-15T18:00:00.000Z",
  timeZone: "America/Los_Angeles",
  needsYou: [{ id: "need-1", agentId: "a1", agentName: "Maya", summary: "Approve the refund", status: "pending", attention: "needs_you", triageState: null, system: "Stripe", url: null, occurredAt: "2026-12-16T08:00:00.000Z" }],
  failed: [],
  waiting: [],
  hasntReported: [{ agentId: "a2", agentName: "Nightly research", lastReportedAt: "2026-12-15T10:10:00.000Z", message: "Nightly research hasn't reported since Tue 2:10am PT" }],
  done: [{ agentId: "a1", agentName: "Maya", count: 3 }],
  doneCount: 3,
  reportedAmounts: [],
};

beforeEach(() => {
  vi.stubEnv("MONOLOGUE_WORKSPACE_DEV", "0");
  vi.stubEnv("RESEND_API_KEY", "test-only-key");
  vi.stubEnv("MONOLOGUE_EMAIL_FROM", "Monologue <support@example.test>");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("morning brief email", () => {
  it("omits zero counts and keeps digest links plus honest silence wording", () => {
    expect(morningBriefSubject(brief)).toBe("3 done, 1 needs you, 1 hasn't reported");
    expect(morningBriefSubject({ ...brief, doneCount: 0, done: [], needsYou: [], hasntReported: brief.hasntReported })).toBe("1 hasn't reported");
    const email = buildMorningBriefEmail({
      workspaceId: "ws-1", workspaceName: "Studio", origin: "https://monologue.example.test", brief,
    });
    expect(email.subject).toBe("3 done, 1 needs you, 1 hasn't reported");
    expect(email.text).toContain("Nightly research hasn't reported since Tue 2:10am PT");
    expect(email.text).not.toContain("didn't run");
    expect(email.html).toContain("Hasn&#39;t reported");
    expect(email.html).toContain("reported since Tue 2:10am PT");
    expect(email.html).toContain("ref=digest");
    expect(email.text).toContain("https://monologue.example.test/feed?workspaceId=ws-1&ref=digest");
    expect(email.html).toContain("/settings/reports?workspaceId=ws-1&amp;ref=digest");
    expect(email.text).toContain("Adjust or turn off this morning email");
  });

  it("confirms only an accepted Resend receipt", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ id: "provider-email-id" }));
    vi.stubGlobal("fetch", fetch);
    expect(await sendMorningBriefEmail({
      workspaceId: "ws-1", to: "owner@example.test", workspaceName: "Studio",
      origin: "https://monologue.example.test", brief, localDate: "2026-12-16",
    })).toBe("sent");
    expect(fetch.mock.calls[0][1].headers["Idempotency-Key"]).toBe("morning-brief/ws-1/2026-12-16");
  });
});
