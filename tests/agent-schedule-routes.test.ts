import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { migrateFixture } from "./helpers/migrate-fixture";

const fixture = vi.hoisted(() => ({ db: undefined as unknown as PrismaClient, context: vi.fn() }));
vi.mock("@/lib/db", () => ({ get db() { return fixture.db; } }));
vi.mock("@/lib/workspace", () => ({ getWorkspaceContext: fixture.context }));
vi.mock("server-only", () => ({}));

import { PATCH as saveSchedule } from "@/app/api/agents/[agentId]/schedule/route";
import { POST as pauseWatch } from "@/app/api/agents/[agentId]/watch/route";

const origin = "https://schedule.example.test";
let directory: string;
let agentId: string;

beforeAll(async () => {
  directory = mkdtempSync(path.join(tmpdir(), "monologue-schedule-test-"));
  const url = `file:${path.join(directory, "test.db")}`;
  await migrateFixture(url);
  fixture.db = new PrismaClient({ datasourceUrl: url });
  for (const id of ["sched-owner", "sched-member", "sched-outsider"]) {
    await fixture.db.user.create({ data: { id, name: id, email: `${id}@example.test`, emailVerified: true } });
  }
  await fixture.db.workspace.create({ data: { id: "sched-workspace", name: "Schedule studio", ownerId: "sched-owner", kind: "shared" } });
  await fixture.db.workspaceMember.create({ data: { workspaceId: "sched-workspace", userId: "sched-owner", role: "owner" } });
  await fixture.db.workspaceMember.create({ data: { workspaceId: "sched-workspace", userId: "sched-member", role: "member" } });
  await fixture.db.workspace.create({ data: { id: "foreign-workspace", name: "Other", ownerId: "sched-outsider", personalOwnerId: "sched-outsider" } });
});

beforeEach(async () => {
  vi.stubEnv("MONOLOGUE_MODE", "cloud");
  await fixture.db.agent.deleteMany();
  const agent = await fixture.db.agent.create({ data: { workspaceId: "sched-workspace", name: "Nightly research" } });
  agentId = agent.id;
  fixture.context.mockReset();
  fixture.context.mockResolvedValue({ user: { id: "sched-owner" }, workspace: { id: "sched-workspace" } });
});

afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await fixture.db?.$disconnect();
  if (directory) rmSync(directory, { recursive: true, force: true });
});

function scheduleRequest(body: unknown, workspaceId = "sched-workspace", headers: Record<string, string> = {}) {
  return saveSchedule(new Request(`${origin}/api/agents/${agentId}/schedule`, {
    method: "PATCH",
    headers: { Origin: origin, "Content-Type": "application/json", "x-monologue-workspace": workspaceId, ...headers },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ agentId }) });
}

function watchRequest(body: unknown, workspaceId = "sched-workspace", headers: Record<string, string> = {}) {
  return pauseWatch(new Request(`${origin}/api/agents/${agentId}/watch`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json", "x-monologue-workspace": workspaceId, ...headers },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ agentId }) });
}

const daily = { expectedEveryHours: 24, expectedByHour: 9, graceMinutes: 60, watchTimeZone: "America/Los_Angeles" };

describe("agent schedule and pause-watch APIs", () => {
  it("lets a workspace member save a daily watch and pause it", async () => {
    fixture.context.mockResolvedValue({ user: { id: "sched-member" }, workspace: { id: "sched-workspace" } });
    const saved = await scheduleRequest(daily);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ schedule: { expectedEveryHours: 24, expectedByHour: 9, paused: false } });
    const paused = await watchRequest({ paused: true });
    expect(paused.status).toBe(200);
    expect((await fixture.db.agent.findUniqueOrThrow({ where: { id: agentId } })).silencedAt).toBeTruthy();
    expect((await watchRequest({ paused: false })).status).toBe(200);
    expect((await fixture.db.agent.findUniqueOrThrow({ where: { id: agentId } })).silencedAt).toBeNull();
  });

  it("requires same-origin membership and hides foreign agents", async () => {
    expect((await scheduleRequest(daily, "sched-workspace", { Origin: "https://other.example.test" })).status).toBe(403);
    fixture.context.mockResolvedValueOnce(null);
    expect((await scheduleRequest(daily)).status).toBe(403);
    fixture.context.mockResolvedValue({ user: { id: "sched-outsider" }, workspace: { id: "foreign-workspace" } });
    expect((await scheduleRequest(daily, "foreign-workspace")).status).toBe(404);
    expect((await watchRequest({ paused: true }, "sched-workspace", { Origin: "https://other.example.test" })).status).toBe(403);
  });
});
