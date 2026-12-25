import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { migrateFixture } from "./helpers/migrate-fixture";

const fixture = vi.hoisted(() => ({ db: undefined as unknown as PrismaClient }));
vi.mock("@/lib/db", () => ({ get db() { return fixture.db; } }));
vi.mock("server-only", () => ({}));

import { GET, POST } from "@/app/api/cron/morning-brief/route";
import { workspaceFeedAccess } from "@/lib/billing-access";
import { isQuietMorningBrief, loadMorningBrief } from "@/lib/morning-brief";
import { runMorningBriefCron, shouldSendMorningEmail } from "@/lib/morning-brief-cron";
import { ensurePersonalWorkspace } from "@/lib/workspace-service";
import { saveReportSettings } from "@/lib/workspace-reports";

const origin = "https://cron.example.test";
let directory: string;

beforeAll(async () => {
  directory = mkdtempSync(path.join(tmpdir(), "monologue-cron-test-"));
  const url = `file:${path.join(directory, "test.db")}`;
  await migrateFixture(url);
  fixture.db = new PrismaClient({ datasourceUrl: url });
  await fixture.db.user.create({ data: { id: "cron-owner", name: "Owner", email: "owner@example.test", emailVerified: true } });
  await fixture.db.workspace.create({ data: { id: "cron-workspace", name: "Cron studio", ownerId: "cron-owner", personalOwnerId: "cron-owner" } });
});

beforeEach(async () => {
  vi.stubEnv("MONOLOGUE_MODE", "cloud");
  vi.stubEnv("CRON_SECRET", "cron-test-secret");
  vi.stubEnv("RESEND_API_KEY", "test-only-key");
  vi.stubEnv("MONOLOGUE_EMAIL_FROM", "Monologue <support@example.test>");
  vi.stubEnv("MONOLOGUE_URL", origin);
  vi.stubEnv("MONOLOGUE_WORKSPACE_DEV", "0");
  await fixture.db.action.deleteMany();
  await fixture.db.agent.deleteMany();
  await fixture.db.workspaceReportSettings.deleteMany();
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
afterAll(async () => {
  await fixture.db?.$disconnect();
  if (directory) rmSync(directory, { recursive: true, force: true });
});

function cronRequest(token?: string, method = "GET") {
  return new Request(`${origin}/api/cron/morning-brief`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

async function enableEmail(overrides: Record<string, unknown> = {}) {
  await fixture.db.workspaceReportSettings.create({
    data: { workspaceId: "cron-workspace", emailEnabled: true, hour: 9, timeZone: "America/Los_Angeles", ...overrides },
  });
}

describe("morning brief cron auth", () => {
  it("fails closed when CRON_SECRET is unset", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(cronRequest("anything"))).status).toBe(503);
  });

  it("rejects a missing or invalid bearer token", async () => {
    expect((await GET(cronRequest())).status).toBe(401);
    expect((await POST(cronRequest("wrong-secret", "POST"))).status).toBe(401);
  });
});

describe("morning brief cron delivery", () => {
  it("matches the workspace local hour and respects the 20 hour dedupe window", () => {
    const settings = { emailEnabled: true, hour: 9, timeZone: "America/Los_Angeles", lastSentAt: null };
    expect(shouldSendMorningEmail(settings, new Date("2026-12-16T17:05:00Z"))).toBe(true);
    expect(shouldSendMorningEmail(settings, new Date("2026-12-16T18:05:00Z"))).toBe(false);
    expect(shouldSendMorningEmail({ ...settings, lastSentAt: new Date("2026-12-16T08:00:00Z") }, new Date("2026-12-16T17:05:00Z"))).toBe(false);
    expect(shouldSendMorningEmail({ ...settings, lastSentAt: new Date("2026-12-15T16:00:00Z") }, new Date("2026-12-16T17:05:00Z"))).toBe(true);
  });

  it("skips a quiet day and still sends when only a watched agent hasn't reported", async () => {
    await enableEmail();
    const fetch = vi.fn().mockResolvedValue(Response.json({ id: "email-1" }));
    vi.stubGlobal("fetch", fetch);
    const quiet = await runMorningBriefCron(new Date("2026-12-16T17:05:00Z"), origin);
    expect(quiet.results).toEqual([{ workspaceId: "cron-workspace", status: "quiet" }]);
    expect(fetch).not.toHaveBeenCalled();
    expect((await fixture.db.workspaceReportSettings.findUniqueOrThrow({ where: { workspaceId: "cron-workspace" } })).lastSentAt).toBeNull();

    await fixture.db.agent.create({
      data: {
        id: "watched-agent", workspaceId: "cron-workspace", name: "Nightly research",
        expectedEveryHours: 24, expectedByHour: 2, graceMinutes: 60, watchTimeZone: "America/Los_Angeles",
        createdAt: new Date("2026-12-10T00:00:00Z"),
      },
    });
    const overdue = await runMorningBriefCron(new Date("2026-12-16T17:05:00Z"), origin);
    expect(overdue.results).toEqual([{ workspaceId: "cron-workspace", status: "sent" }]);
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.subject).toBe("1 hasn't reported");
    expect(body.text).toContain("hasn't reported");
    expect(body.text).not.toContain("didn't run");
    expect(body.html).toContain("ref=digest");
    expect((await fixture.db.workspaceReportSettings.findUniqueOrThrow({ where: { workspaceId: "cron-workspace" } })).lastSentAt?.toISOString())
      .toBe("2026-12-16T17:05:00.000Z");
  });

  it("still sends when only older untriaged open items remain, and names them as older backlog", async () => {
    await enableEmail();
    await fixture.db.action.create({
      data: {
        workspaceId: "cron-workspace", agentName: "Codex", verb: "Sent",
        summary: "Ancient untriaged failure that should stay collapsed",
        category: "communication", status: "failed", system: "Email",
        occurredAt: new Date("2026-10-03T12:00:00Z"), createdAt: new Date("2026-10-03T12:00:00Z"),
      },
    });
    const fetch = vi.fn().mockResolvedValue(Response.json({ id: "email-older" }));
    vi.stubGlobal("fetch", fetch);
    const older = await runMorningBriefCron(new Date("2026-12-16T17:05:00Z"), origin);
    expect(older.results).toEqual([{ workspaceId: "cron-workspace", status: "sent" }]);
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.subject).toBe("1 older open");
    expect(body.text).toContain("Older open items: 1 failed — Review in feed");
    expect(body.html).toContain("Older open items: 1 failed");
    expect(body.html).toContain("status=attention");
    expect(body.text).not.toContain("Ancient untriaged failure that should stay collapsed");
    expect(body.html).not.toContain("Ancient untriaged failure that should stay collapsed");
  });

  it("skips an empty new workspace, then sends the next morning after the first report", async () => {
    await fixture.db.user.create({ data: { id: "new-cron-owner", name: "New owner", email: "new-owner@example.test", emailVerified: true } });
    const workspace = await ensurePersonalWorkspace("new-cron-owner");
    expect(await fixture.db.workspaceReportSettings.findUnique({ where: { workspaceId: workspace.id } })).toMatchObject({
      emailEnabled: true, hour: 9, timeZone: "America/Los_Angeles",
    });
    await fixture.db.agent.create({ data: { workspaceId: workspace.id, name: "Unwatched agent" } });

    const access = await workspaceFeedAccess(workspace.id);
    const emptyBrief = await loadMorningBrief(workspace.id, access, { now: new Date("2026-12-16T17:05:00Z"), timeZone: "America/Los_Angeles" });
    expect(emptyBrief).toMatchObject({ needsYou: [], failed: [], waiting: [], hasntReported: [], done: [], doneItems: [], doneCount: 0 });
    expect(isQuietMorningBrief(emptyBrief)).toBe(true);

    const fetch = vi.fn().mockResolvedValue(Response.json({ id: "email-first-report" }));
    vi.stubGlobal("fetch", fetch);
    const quiet = await runMorningBriefCron(new Date("2026-12-16T17:05:00Z"), origin);
    expect(quiet.results).toEqual(expect.arrayContaining([{ workspaceId: workspace.id, status: "quiet" }]));
    expect(quiet.results.every(result => result.status !== "error")).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    expect((await fixture.db.workspaceReportSettings.findUniqueOrThrow({ where: { workspaceId: workspace.id } })).lastSentAt).toBeNull();

    await fixture.db.action.create({
      data: {
        workspaceId: workspace.id, agentName: "Unwatched agent", verb: "Sent",
        summary: "Sent the first overnight report.", category: "communication", status: "completed", system: "Email",
        occurredAt: new Date("2026-12-17T16:00:00Z"), createdAt: new Date("2026-12-17T16:00:00Z"),
      },
    });
    const sent = await runMorningBriefCron(new Date("2026-12-17T17:05:00Z"), origin);
    expect(sent.results).toEqual(expect.arrayContaining([{ workspaceId: workspace.id, status: "sent" }]));
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.to).toEqual(["new-owner@example.test"]);
    expect(body.subject).toBe("1 done overnight");
    expect(body.text).toContain("Sent the first overnight report.");
    expect((await fixture.db.workspaceReportSettings.findUniqueOrThrow({ where: { workspaceId: workspace.id } })).lastSentAt?.toISOString())
      .toBe("2026-12-17T17:05:00.000Z");
  });

  it("does not send after a new workspace owner turns the morning email off", async () => {
    await fixture.db.user.create({ data: { id: "opt-out-owner", name: "Opt out", email: "opt-out@example.test", emailVerified: true } });
    const workspace = await ensurePersonalWorkspace("opt-out-owner");
    await saveReportSettings(workspace.id, "opt-out-owner", {
      emailEnabled: false, slackEnabled: false, slackChannel: null, hour: 9, timeZone: "America/Los_Angeles",
    });
    await fixture.db.action.create({
      data: {
        workspaceId: workspace.id, agentName: "Codex", verb: "Sent",
        summary: "Sent a report after opting out.", category: "communication", status: "completed", system: "Email",
        occurredAt: new Date("2026-12-16T16:00:00Z"), createdAt: new Date("2026-12-16T16:00:00Z"),
      },
    });
    const fetch = vi.fn().mockResolvedValue(Response.json({ id: "email-opt-out" }));
    vi.stubGlobal("fetch", fetch);
    const optedOut = await runMorningBriefCron(new Date("2026-12-16T17:05:00Z"), origin);
    expect(optedOut.results.find(result => result.workspaceId === workspace.id)).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    expect((await fixture.db.workspaceReportSettings.findUniqueOrThrow({ where: { workspaceId: workspace.id } })).lastSentAt).toBeNull();
  });

  it("updates lastSentAt only after Resend confirms delivery", async () => {
    await enableEmail();
    await fixture.db.agent.create({
      data: {
        workspaceId: "cron-workspace", name: "Nightly research",
        expectedEveryHours: 6, graceMinutes: 0, createdAt: new Date("2026-12-10T00:00:00Z"),
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ message: "nope" }, { status: 500 })));
    const failed = await runMorningBriefCron(new Date("2026-12-16T17:05:00Z"), origin);
    expect(failed.results[0]?.status).toBe("unconfirmed");
    expect((await fixture.db.workspaceReportSettings.findUniqueOrThrow({ where: { workspaceId: "cron-workspace" } })).lastSentAt).toBeNull();
  });
});
