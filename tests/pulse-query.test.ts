import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { migrateFixture } from "./helpers/migrate-fixture";

const fixture = vi.hoisted(() => ({ db: undefined as unknown as PrismaClient }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ get db() { return fixture.db; } }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn }));

import { loadPulseFacts, loadPulseSnapshot, PULSE_AGENT_SELECT } from "@/lib/pulse-query";

const PRIVATE = {
  summary: "SECRET_SUMMARY_wire_the_invoice",
  url: "https://books.example/private-invoice",
  objectName: "Confidential invoice",
  agentName: "Jane Private Bot",
  workspaceName: "Jane Personal Workspace",
  email: "jane@secret.example",
  customPlatform: "Jane Custom Platform",
  customSystem: "Jane Private Mail System",
  objectType: "Jane Private Object Type",
};

let directory: string;

beforeAll(async () => {
  directory = mkdtempSync(path.join(tmpdir(), "monologue-pulse-"));
  const url = `file:${path.join(directory, "pulse.db")}`;
  await migrateFixture(url);
  fixture.db = new PrismaClient({ datasourceUrl: url });
});

afterAll(async () => {
  try { await fixture.db?.$disconnect(); }
  finally { if (directory) rmSync(directory, { recursive: true, force: true }); }
});

async function seedWorkspace(index: number, platform: string, category: string, status: string, actions: number) {
  const userId = `pulse-user-${index}`;
  const workspaceId = `pulse-ws-${index}`;
  const agentId = `pulse-agent-${index}`;
  await fixture.db.user.create({ data: { id: userId, name: `Person ${index}`, email: index === 0 ? PRIVATE.email : `pulse-${index}@example.test`, emailVerified: true } });
  await fixture.db.workspace.create({ data: { id: workspaceId, name: index === 0 ? PRIVATE.workspaceName : `Workspace ${index}`, ownerId: userId, personalOwnerId: userId } });
  await fixture.db.agent.create({ data: { id: agentId, workspaceId, name: index === 0 ? PRIVATE.agentName : `Agent ${index}`, platform, connectedByUserId: userId } });
  await fixture.db.action.createMany({
    data: Array.from({ length: actions }, (_, actionIndex) => ({
      id: `${agentId}-action-${actionIndex}`,
      workspaceId,
      agentId,
      agentName: index === 0 ? PRIVATE.agentName : `Agent ${index}`,
      verb: "Sent",
      summary: index === 0 ? PRIVATE.summary : `Reported ${category} action`,
      category,
      status,
      system: "Email",
      objectName: index === 0 ? PRIVATE.objectName : null,
      url: index === 0 ? PRIVATE.url : null,
    })),
  });
}

describe("pulse query boundary", () => {
  it("returns an empty snapshot when the database has no actions", async () => {
    const snapshot = await loadPulseSnapshot(fixture.db);
    expect(snapshot).toMatchObject({ source: "empty", totalActions: 0, categories: [], platforms: [] });
  });

  it("publishes live aggregates from the first reported actions without leaking private fields", async () => {
    await seedWorkspace(0, PRIVATE.customPlatform, "communication", "completed", 3);
    await seedWorkspace(1, "Codex", "code", "failed", 2);
    await seedWorkspace(2, "Codex", "social", "pending", 3);
    await fixture.db.action.update({
      where: { id: "pulse-agent-0-action-0" },
      data: { system: "LinkedIn.com", objectType: "direct_message", occurredAt: new Date("2025-01-01") },
    });
    await fixture.db.action.update({
      where: { id: "pulse-agent-0-action-1" },
      data: { system: "LinkedIn.com", occurredAt: new Date("2025-01-01") },
    });
    await fixture.db.action.update({
      where: { id: "pulse-agent-0-action-2" },
      data: { system: PRIVATE.customSystem, objectType: PRIVATE.objectType },
    });
    const facts = await loadPulseFacts(fixture.db);
    expect(facts.reduce((sum, fact) => sum + (fact.count ?? 1), 0)).toBe(8);
    const snapshot = await loadPulseSnapshot(fixture.db);
    expect(snapshot.source).toBe("live");
    expect(snapshot.totalActions).toBe(8);
    expect(snapshot.categories).toEqual([
      expect.objectContaining({ id: "social", sharePercent: 50, completedPercent: 25, pendingPercent: 75 }),
      expect.objectContaining({ id: "code", sharePercent: 25, failedPercent: 100 }),
      expect.objectContaining({ id: "communication", sharePercent: 25, completedPercent: 100 }),
    ]);
    await fixture.db.action.updateMany({
      where: { system: "LinkedIn.com" },
      data: { occurredAt: new Date("2099-01-01") },
    });
    expect(await loadPulseSnapshot(fixture.db)).toEqual(snapshot);
    expect(await fixture.db.action.count({ where: { category: "communication" } })).toBe(3);
    const payload = JSON.stringify(snapshot);
    for (const value of Object.values(PRIVATE)) expect(payload).not.toContain(value);
    for (const field of ["LinkedIn.com", "direct_message", "objectType"]) expect(payload).not.toContain(field);
    expect(snapshot.platforms.some(row => row.id === "other")).toBe(true);
    expect(snapshot.platforms.some(row => row.id === "codex")).toBe(true);
    expect(Object.keys(PULSE_AGENT_SELECT).sort()).toEqual(["id", "platform"]);
  });

  it("returns an empty snapshot when the query fails", async () => {
    const broken = { action: { groupBy: async () => { throw new Error("db down"); } }, agent: { findMany: async () => [] } };
    expect(await loadPulseSnapshot(broken as unknown as PrismaClient)).toMatchObject({ source: "empty", totalActions: 0 });
  });
});
