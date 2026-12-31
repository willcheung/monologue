import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { buildMorningBriefEmail, formatBriefWhen, morningBriefSubject, oneLineSummary, selectOvernightHighlights, sendMorningBriefEmail } from "@/lib/morning-email";
import type { MorningBrief, MorningBriefItem } from "@/lib/morning-brief";

const now = new Date("2026-12-16T17:05:00.000Z");

function item(overrides: Partial<MorningBriefItem> & Pick<MorningBriefItem, "id" | "summary">): MorningBriefItem {
  return {
    agentId: "a1", agentName: "Maya", status: "pending", attention: null, triageState: null,
    system: "Stripe", url: null, occurredAt: "2026-12-16T08:00:00.000Z",
    ...overrides,
  };
}

const brief: MorningBrief = {
  since: "2026-12-15T18:00:00.000Z",
  timeZone: "America/Los_Angeles",
  needsYou: [item({ id: "need-1", summary: "Approve the refund", attention: "needs_you" })],
  failed: [],
  waiting: [],
  hasntReported: [{ agentId: "a2", agentName: "Nightly research", lastReportedAt: "2026-12-15T10:10:00.000Z", message: "Nightly research hasn't reported since Tue 2:10am PT" }],
  done: [{ agentId: "a1", agentName: "Maya", count: 3 }],
  doneItems: [
    item({ id: "done-1", summary: "Sent the receipt", status: "completed", occurredAt: "2026-12-16T07:30:00.000Z" }),
    item({ id: "done-2", summary: "Refunded the duplicate charge", status: "completed", occurredAt: "2026-12-16T06:10:00.000Z" }),
    item({ id: "done-3", summary: "Updated the invoice", status: "completed", occurredAt: "2026-12-15T20:00:00.000Z" }),
  ],
  doneCount: 3,
  reportedAmounts: [],
};

function emailFor(next: MorningBrief) {
  return buildMorningBriefEmail({
    workspaceId: "ws-1", workspaceName: "Studio", origin: "https://monologue.example.test", brief: next, now,
  });
}

function escapeForAssert(value: string) {
  return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

beforeEach(() => {
  vi.stubEnv("MONOLOGUE_WORKSPACE_DEV", "0");
  vi.stubEnv("RESEND_API_KEY", "test-only-key");
  vi.stubEnv("MONOLOGUE_EMAIL_FROM", "Monologue <support@example.test>");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("morning brief email", () => {
  it("gives grouped Done links the exact sub-bot and workspace filters", () => {
    const grokBotName = "@willcheung X Distribution & <news>";
    const email = emailFor({
      ...brief, doneCount: 1, doneItems: [],
      done: [{ agentId: "shared-bot", agentName: grokBotName, count: 1, grokBotName }],
    });
    const href = email.text.split("\n").map(line => line.trim()).find(line => line.includes("grokBotName="))!;
    expect(Object.fromEntries(new URL(href).searchParams)).toEqual({
      workspaceId: "ws-1", ref: "digest", agentId: "shared-bot", grokBotName, status: "completed", from: brief.since,
    });
    expect(email.html).toContain(escapeForAssert(grokBotName));
    expect(email.html).toContain(escapeForAssert(href));
  });

  it("leads with overnight activity and names older open backlog separately", () => {
    expect(morningBriefSubject(brief)).toBe("1 needs you, 1 hasn't reported, 3 done overnight");
    expect(morningBriefSubject({ ...brief, doneCount: 0, done: [], doneItems: [], needsYou: [], hasntReported: brief.hasntReported })).toBe("1 hasn't reported");
    expect(morningBriefSubject({
      ...brief, needsYou: [], hasntReported: [], doneCount: 5, done: [{ agentId: "a1", agentName: "Maya", count: 5 }],
      failed: Array.from({ length: 27 }, (_, index) => item({ id: `old-fail-${index}`, status: "failed", summary: `Old failure ${index}`, occurredAt: "2026-10-03T12:00:00.000Z" })),
      waiting: Array.from({ length: 12 }, (_, index) => item({ id: `old-wait-${index}`, summary: `Old wait ${index}`, occurredAt: "2026-12-10T12:00:00.000Z" })),
    })).toBe("5 done overnight · 39 older open");
    expect(morningBriefSubject({
      ...brief, needsYou: [], hasntReported: [], doneCount: 5, done: [{ agentId: "a1", agentName: "Maya", count: 5 }],
      failed: [
        item({ id: "fail-1", status: "failed", summary: "Send failed", occurredAt: "2026-12-16T08:10:00.000Z" }),
        item({ id: "fail-2", status: "failed", summary: "Charge failed", occurredAt: "2026-12-16T08:20:00.000Z" }),
        ...Array.from({ length: 12 }, (_, index) => item({ id: `old-wait-${index}`, summary: `Old wait ${index}`, occurredAt: "2026-12-01T12:00:00.000Z" })),
      ],
      waiting: [],
    })).toBe("2 failed overnight, 5 done overnight · 12 older open");
    expect(morningBriefSubject({
      ...brief, needsYou: [], hasntReported: [], doneCount: 0, done: [], doneItems: [],
      failed: [item({ id: "old-fail", status: "failed", summary: "Old failure", occurredAt: "2026-10-03T12:00:00.000Z" })],
    })).toBe("1 older open");
  });

  it("renders compact overnight rows with a small View link and honest silence wording", () => {
    const email = emailFor(brief);
    expect(email.subject).toBe("1 needs you, 1 hasn't reported, 3 done overnight");
    expect(email.text).toContain("Nightly research hasn't reported since Tue 2:10am PT");
    expect(email.text).not.toContain("didn't run");
    expect(email.html).toContain("Hasn&#39;t reported");
    expect(email.html).toContain("reported since Tue 2:10am PT");
    expect(email.html).toContain("ref=digest");
    expect(email.text).toContain("https://monologue.example.test/feed?workspaceId=ws-1&ref=digest");
    expect(email.html).toContain("/settings/reports?workspaceId=ws-1&amp;ref=digest");
    expect(email.text).toContain("Adjust or turn off this morning email");
    expect(email.html).toContain("<strong style=\"color:#20201d;font-weight:bold\">Maya</strong> · Stripe · 12:00 AM");
    expect(email.html).toContain("Approve the refund");
    expect(email.html).toContain(">View</a>");
    expect(email.html).not.toMatch(/<a href="[^"]+"[^>]*>Approve the refund<\/a>/);
    expect(email.html).not.toContain("didn't run");
    expect(email.text).toContain("Maya · Stripe · 12:00 AM");
    expect(email.text).toContain("Approve the refund");
    expect(email.text).toContain("action=need-1");
    expect(formatBriefWhen("2026-12-15T20:00:00.000Z", "America/Los_Angeles", now)).toBe("Yesterday 12:00 PM");
  });

  it("truncates long summaries to one line and never wraps the paragraph in a link", () => {
    const long = "Approved the refund after checking the duplicate charge, the original invoice, the customer note, and the remaining balance on the account.";
    expect(oneLineSummary(`  ${long.replace(" ", "\n")}  `).length).toBeLessThanOrEqual(120);
    expect(oneLineSummary(long).endsWith("…")).toBe(true);
    const email = emailFor({
      ...brief,
      needsYou: [item({ id: "need-long", summary: long, attention: "needs_you" })],
    });
    expect(email.html).toContain(oneLineSummary(long));
    expect(email.html).not.toContain(long);
    expect(email.html).not.toMatch(new RegExp(`<a href="[^"]+"[^>]*>${oneLineSummary(long).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</a>`));
    expect(email.text).toContain(oneLineSummary(long));
    expect(email.text).not.toContain(long);
  });

  it("caps overnight sections at 5 items and collapses older backlog into one footer", () => {
    const overnightFailed = Array.from({ length: 7 }, (_, index) => item({
      id: `fail-${index}`, status: "failed", summary: `Overnight failure ${index}`, occurredAt: `2026-12-16T0${index}:10:00.000Z`,
    }));
    const olderFailed = Array.from({ length: 27 }, (_, index) => item({
      id: `old-fail-${index}`, status: "failed", summary: `Ancient failure ${index} with a long untriaged summary that should stay out of the email body`, occurredAt: "2026-10-03T12:00:00.000Z",
    }));
    const olderWaiting = Array.from({ length: 12 }, (_, index) => item({
      id: `old-wait-${index}`, summary: `Ancient wait ${index}`, occurredAt: "2026-12-10T12:00:00.000Z",
    }));
    const email = emailFor({
      ...brief,
      needsYou: [],
      hasntReported: [],
      doneCount: 0,
      done: [],
      doneItems: [],
      failed: [...overnightFailed, ...olderFailed],
      waiting: olderWaiting,
    });
    expect(email.subject).toBe("7 failed overnight · 39 older open");
    expect(email.html).toContain("Failed overnight");
    expect(email.html).toContain("Overnight failure 0");
    expect(email.html).toContain("Overnight failure 4");
    expect(email.html).not.toContain("Overnight failure 5");
    expect(email.html).toContain("+ 2 more in feed");
    expect(email.html).toContain("Older open items: 27 failed, 12 waiting");
    expect(email.html).toContain("Review in feed");
    expect(email.html).toContain("status=attention");
    expect(email.html).not.toContain("Ancient failure 0");
    expect(email.html).not.toContain("Ancient wait 0");
    expect(email.text).toContain("+ 2 more in feed");
    expect(email.text).toContain("Older open items: 27 failed, 12 waiting — Review in feed");
    expect(email.text).toContain("status=attention");
    expect(email.text).not.toContain("Ancient failure 0");
  });

  it("shows overnight done summaries when there are 5 or fewer, without an overflow link", () => {
    const few = emailFor(brief);
    expect(few.html).toContain("Done overnight");
    expect(few.html).toContain("Sent the receipt");
    expect(few.html).toContain("Refunded the duplicate charge");
    expect(few.html).toContain("Updated the invoice");
    expect(few.html).toContain("action=done-1");
    expect(few.html).not.toContain("3 completed reports");
    expect(few.html).not.toContain("more in feed");
    expect(few.text).toContain("Sent the receipt");
    expect(few.text).toContain("action=done-1");
    expect(few.text).not.toContain("Maya: 3 completed reports");
    expect(few.text).not.toContain("more in feed");
  });

  it("selects a balanced newest-first teaser when several agents finished overnight", () => {
    const items = [
      item({ id: "b1", agentId: "billion", agentName: "Billion", status: "completed", summary: "Billion newest", occurredAt: "2026-12-16T08:00:00.000Z" }),
      item({ id: "b2", agentId: "billion", agentName: "Billion", status: "completed", summary: "Billion second", occurredAt: "2026-12-16T07:00:00.000Z" }),
      item({ id: "b3", agentId: "billion", agentName: "Billion", status: "completed", summary: "Billion third", occurredAt: "2026-12-16T06:00:00.000Z" }),
      item({ id: "b4", agentId: "billion", agentName: "Billion", status: "completed", summary: "Billion fourth", occurredAt: "2026-12-16T05:00:00.000Z" }),
      item({ id: "b5", agentId: "billion", agentName: "Billion", status: "completed", summary: "Billion fifth", occurredAt: "2026-12-16T04:00:00.000Z" }),
      item({ id: "b6", agentId: "billion", agentName: "Billion", status: "completed", summary: "Billion sixth", occurredAt: "2026-12-16T03:00:00.000Z" }),
      item({ id: "b7", agentId: "billion", agentName: "Billion", status: "completed", summary: "Billion seventh", occurredAt: "2026-12-16T02:00:00.000Z" }),
      item({ id: "c1", agentId: "ceo", agentName: "Monologue CEO", status: "completed", summary: "CEO newest", occurredAt: "2026-12-16T01:30:00.000Z" }),
      item({ id: "c2", agentId: "ceo", agentName: "Monologue CEO", status: "completed", summary: "CEO older", occurredAt: "2026-12-16T01:00:00.000Z" }),
    ];
    expect(selectOvernightHighlights(items).map(entry => entry.id)).toEqual(["b1", "b2", "b3", "c1", "c2"]);
    expect(selectOvernightHighlights(items.slice(0, 3)).map(entry => entry.id)).toEqual(["b1", "b2", "b3"]);
    expect(selectOvernightHighlights([])).toEqual([]);
  });

  it("shows a few overnight highlights and a link to the rest when more than 5 finished", () => {
    const manyItems = [
      item({ id: "b1", agentId: "billion", agentName: "Billion", status: "completed", summary: "Published the weekly recap", occurredAt: "2026-12-16T08:00:00.000Z" }),
      item({ id: "b2", agentId: "billion", agentName: "Billion", status: "completed", summary: "Filed the overnight invoices", occurredAt: "2026-12-16T07:00:00.000Z" }),
      item({ id: "b3", agentId: "billion", agentName: "Billion", status: "completed", summary: "Closed the support thread", occurredAt: "2026-12-16T06:00:00.000Z" }),
      item({ id: "b4", agentId: "billion", agentName: "Billion", status: "completed", summary: "Updated the pricing page", occurredAt: "2026-12-16T05:00:00.000Z" }),
      item({ id: "b5", agentId: "billion", agentName: "Billion", status: "completed", summary: "Queued the partner note", occurredAt: "2026-12-16T04:00:00.000Z" }),
      item({ id: "b6", agentId: "billion", agentName: "Billion", status: "completed", summary: "Archived the old draft", occurredAt: "2026-12-16T03:00:00.000Z" }),
      item({ id: "b7", agentId: "billion", agentName: "Billion", status: "completed", summary: "Logged the usage snapshot", occurredAt: "2026-12-16T02:00:00.000Z" }),
      item({ id: "c1", agentId: "ceo", agentName: "Monologue CEO", status: "completed", summary: "Sent the morning standup notes", occurredAt: "2026-12-16T01:30:00.000Z" }),
      item({ id: "c2", agentId: "ceo", agentName: "Monologue CEO", status: "completed", summary: "Booked the design review", occurredAt: "2026-12-16T01:00:00.000Z" }),
    ];
    const many = emailFor({
      ...brief,
      needsYou: [],
      hasntReported: [],
      doneCount: 9,
      doneItems: manyItems,
      done: [{ agentId: "billion", agentName: "Billion", count: 7 }, { agentId: "ceo", agentName: "Monologue CEO", count: 2 }],
    });
    expect(many.subject).toBe("9 done overnight");
    expect(many.html).toContain("Done overnight");
    expect(many.html).toContain("Published the weekly recap");
    expect(many.html).toContain("Filed the overnight invoices");
    expect(many.html).toContain("Closed the support thread");
    expect(many.html).toContain("Sent the morning standup notes");
    expect(many.html).toContain("Booked the design review");
    expect(many.html).toContain("action=b1");
    expect(many.html).toContain("action=c1");
    expect(many.html).toContain("action=c2");
    expect(many.html).not.toContain("Updated the pricing page");
    expect(many.html).not.toContain("Queued the partner note");
    expect(many.html).not.toContain("Archived the old draft");
    expect(many.html).not.toContain("Logged the usage snapshot");
    expect(many.html).toContain("View 4 more in feed");
    expect(many.html).toContain("status=completed");
    expect(many.html).toContain("from=2026-12-15T18%3A00%3A00.000Z");
    expect(many.html).toContain("ref=digest");
    expect(many.html).not.toContain("7 completed reports");
    expect(many.html).not.toContain("2 completed reports");
    expect(many.text).toContain("Published the weekly recap");
    expect(many.text).toContain("Sent the morning standup notes");
    expect(many.text).toContain("Booked the design review");
    expect(many.text).toContain("View 4 more in feed");
    expect(many.text).toContain("https://monologue.example.test/feed?workspaceId=ws-1&ref=digest&status=completed&from=2026-12-15T18%3A00%3A00.000Z");
    expect(many.text).not.toContain("Updated the pricing page");
    expect(many.text).not.toContain("Billion: 7 completed reports");
  });

  it("keeps overnight highlights scannable with truncated summaries and escaped names", () => {
    const long = "Published the weekly recap after checking every overnight report, the remaining open items, and the customer notes from yesterday.";
    const email = emailFor({
      ...brief,
      needsYou: [],
      hasntReported: [],
      doneCount: 6,
      doneItems: [
        item({
          id: "done-special",
          agentId: "a1",
          agentName: `Maya <script>alert("x")</script>`,
          status: "completed",
          summary: `${long} <img src=x onerror=alert(1)>`,
          occurredAt: "2026-12-16T08:00:00.000Z",
        }),
        ...Array.from({ length: 5 }, (_, index) => item({
          id: `done-${index}`, status: "completed", summary: `Completed overnight task ${index}`, occurredAt: `2026-12-16T0${index}:00:00.000Z`,
        })),
      ],
      done: [{ agentId: "a1", agentName: `Maya <script>alert("x")</script>`, count: 6 }],
    });
    expect(email.html).toContain("Maya &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(email.html).toContain(escapeForAssert(oneLineSummary(`${long} <img src=x onerror=alert(1)>`)));
    expect(email.html).not.toContain("<script>");
    expect(email.html).not.toContain("<img src=x");
    expect(email.html).not.toContain(long);
    expect(email.html).toContain("View 1 more in feed");
    expect(email.html).not.toMatch(/<a href="[^"]+"[^>]*>Maya /);
    expect(email.text).toContain(`Maya <script>alert("x")</script>`);
    expect(email.text).toContain(oneLineSummary(`${long} <img src=x onerror=alert(1)>`));
    expect(email.text).toContain("View 1 more in feed");
  });

  it("falls back to per-agent counts only when overnight completions have no item details", () => {
    const email = emailFor({
      ...brief,
      needsYou: [],
      hasntReported: [],
      doneCount: 6,
      doneItems: [],
      done: [{ agentId: "a1", agentName: "Maya", count: 6 }],
    });
    expect(email.html).toContain("Maya: <a href=");
    expect(email.html).toContain(">6 completed reports</a>");
    expect(email.html).toContain("agentId=a1");
    expect(email.text).toContain("Maya: 6 completed reports");
  });

  it("renders an empty brief without throwing or inventing activity", () => {
    const empty: MorningBrief = {
      since: "2026-12-15T18:00:00.000Z", timeZone: "America/Los_Angeles",
      needsYou: [], failed: [], waiting: [], hasntReported: [], done: [], doneItems: [], doneCount: 0, reportedAmounts: [],
    };
    expect(morningBriefSubject(empty)).toBe("Morning brief");
    const email = emailFor(empty);
    expect(email.subject).toBe("Morning brief");
    expect(email.openCount).toBe(0);
    expect(email.text).toContain("Studio morning brief");
    expect(email.text).toContain("Open the feed:");
    expect(email.text).toContain("Adjust or turn off this morning email");
    expect(email.html).toContain("Open your feed");
    expect(email.text).not.toContain("didn't run");
    expect(email.html).not.toContain("didn't run");
    expect(email.text).not.toContain("Needs you");
    expect(email.html).not.toContain("Hasn&#39;t reported");
    expect(email.text).not.toContain("Done overnight");
    expect(email.html).not.toContain("Done overnight");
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
