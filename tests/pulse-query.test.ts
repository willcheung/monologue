import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PULSE_MIN_ACTIONS, PULSE_MIN_WORKSPACES } from "@/lib/pulse";
import { migrateFixture } from "./helpers/migrate-fixture";

const fixture = vi.hoisted(() => ({ db: undefined as unknown as PrismaClient }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ get db() { return fixture.db; } }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn }));

import { loadPulseFacts, loadPulseSnapshot, PULSE_ACTION_GROUP_BY, PULSE_AGENT_SELECT } from "@/lib/pulse-query";

const PRIVATE = {
  summary: "SECRET_SUMMARY_wire_the_invoice",
  url: "https://books.example/private-invoice",
  objectName: "Confidential invoice",
  agentName: "Jane Private Bot",
  workspaceName: "Jane Personal Workspace",
  email: "jane@secret.example",
  customPlatform: "Jane Custom Platform",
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
  it("returns sample data for a cold-start database and never reads private action fields", async () => {
    await seedWorkspace(0, PRIVATE.customPlatform, "communication", "completed", 3);
    const snapshot = await loadPulseSnapshot(fixture.db);
    expect(snapshot.source).toBe("sample");
    const payload = JSON.stringify(snapshot);
    for (const value of Object.values(PRIVATE)) expect(payload).not.toContain(value);
    expect(PULSE_ACTION_GROUP_BY).not.toEqual(expect.arrayContaining(["summary", "url", "objectName", "agentName"]));
    expect(Object.keys(PULSE_AGENT_SELECT).sort()).toEqual(["id", "platform"]);
  });

  it("publishes live aggregates after the threshold without leaking private fields or custom names", async () => {
    const platforms = ["Claude Code", "Codex", "Grok Bot", "Muse", PRIVATE.customPlatform];
    const categories = ["communication", "code", "task", "calendar", "file"];
    await fixture.db.action.createMany({
      data: Array.from({ length: 18 }, (_, actionIndex) => ({
        id: `pulse-agent-0-extra-${actionIndex}`,
        workspaceId: "pulse-ws-0",
        agentId: "pulse-agent-0",
        agentName: PRIVATE.agentName,
        verb: "Sent",
        summary: PRIVATE.summary,
        category: "communication",
        status: "completed",
        system: "Email",
        objectName: PRIVATE.objectName,
        url: PRIVATE.url,
      })),
    });
    for (let index = 1; index < PULSE_MIN_WORKSPACES; index += 1) {
      await seedWorkspace(index, platforms[index % platforms.length], categories[index % categories.length], index % 7 === 0 ? "failed" : "completed", 21);
    }
    const facts = await loadPulseFacts(fixture.db);
    expect(facts.reduce((sum, fact) => sum + (fact.count ?? 1), 0)).toBeGreaterThanOrEqual(PULSE_MIN_ACTIONS);
    const snapshot = await loadPulseSnapshot(fixture.db);
    expect(snapshot.source).toBe("live");
    expect(snapshot.categories.length).toBeGreaterThan(0);
    const payload = JSON.stringify(snapshot);
    for (const value of [PRIVATE.summary, PRIVATE.url, PRIVATE.objectName, PRIVATE.agentName, PRIVATE.workspaceName, PRIVATE.email, PRIVATE.customPlatform]) {
      expect(payload).not.toContain(value);
    }
    expect(snapshot.platforms.some(row => row.id === "other")).toBe(true);
    expect(snapshot.platforms.every(row => ["grok-bot", "claude-code", "codex", "cursor", "chatgpt", "muse", "openclaw", "hermes", "instinct", "other"].includes(row.id))).toBe(true);
  });
});
