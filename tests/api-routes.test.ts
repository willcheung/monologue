import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { PrismaClient } from "@prisma/client";
import { PrismaLibSQL } from "@prisma/adapter-libsql";
import { NextRequest } from "next/server";
import Stripe from "stripe";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ db: undefined as unknown as PrismaClient, context: vi.fn(), canRead: vi.fn() }));
vi.mock("@/lib/db", () => ({ get db() { return fixture.db; } }));
vi.mock("@/lib/workspace", () => ({ getWorkspaceContext: fixture.context, canReadWorkspace: fixture.canRead }));
vi.mock("server-only", () => ({}));

const stripeFixture = vi.hoisted(() => ({ retrieve: vi.fn(), create: vi.fn(), createCustomer: vi.fn(), update: vi.fn(), preview: vi.fn() }));
vi.mock("stripe", async importOriginal => {
  const { default: StripeSDK } = await importOriginal<typeof import("stripe")>();
  return { default: class extends StripeSDK {
    constructor(...args: ConstructorParameters<typeof StripeSDK>) {
      super(...args);
      this.subscriptions.retrieve = stripeFixture.retrieve;
      this.subscriptions.create = stripeFixture.create;
      this.subscriptions.update = stripeFixture.update;
      this.invoices.createPreview = stripeFixture.preview;
      this.customers.create = stripeFixture.createCustomer;
    }
  } };
});

import { POST as billing } from "@/app/api/billing/route";
import { POST as stripeWebhook } from "@/app/api/billing/webhook/route";
import { feedOptions } from "@/lib/feed-page";
import { listAgentSummaries } from "@/lib/agents";
import { getWeeklyLedger } from "@/lib/weekly-ledger";
import { PATCH as rename } from "@/app/api/agents/[agentId]/name/route";
import { DELETE as deleteAgentRoute } from "@/app/api/agents/[agentId]/route";
import { readTimeline } from "@/lib/mcp-timeline";
import { GET as getFeed } from "@/app/api/feed/route";
import { GET as getActions, POST as postAction } from "@/app/api/actions/route";
import { POST as triageActionRoute } from "@/app/api/actions/[id]/triage/route";
import { loadMorningBrief } from "@/lib/morning-brief";
import { POST as requestConnection } from "@/app/api/connect/request/route";
import { POST as approveConnection } from "@/app/api/connect/approve/route";
import { POST as pollConnection } from "@/app/api/connect/poll/route";
import { ACTION_READ_SCOPE, ACTION_WRITE_SCOPE, createWorkspaceAgentApiKey, DEFAULT_AGENT_SCOPES } from "@/lib/api-keys";
import { ACTION_API_DOCS, ACTION_API_KEY_DOCS, ACTION_MCP_URL, MINIMAL_ACTION_EXAMPLE } from "@/lib/action-api-errors";
import { CATEGORIES, STATUSES } from "@/lib/constants";
import { createSharedWorkspace, inviteWorkspaceMember, removeWorkspaceMember } from "@/lib/workspace-service";
import { getWorkspaceInvitationInfo } from "@/lib/workspace-invitation-info";
import { DELETE as deleteWorkspace } from "@/app/api/workspaces/route";

const origin = "https://request.example.test";
const report = {
  agentName: "Submitted name", verb: "sent", summary: "Fixture: sent a message",
  category: "communication", status: "completed", system: "Email", externalId: "fixture-message",
};
let directory: string;

beforeAll(async () => {
  directory = mkdtempSync(path.join(tmpdir(), "monologue-routes-test-"));
  const url = `file:${path.join(directory, "test.db")}`;
  // Execute committed SQL intact, including PRAGMAs and the legacy partial index.
  const migrationClient = createClient({ url });
  try {
    for (const name of readdirSync("prisma/migrations").filter(name => name !== "migration_lock.toml").sort()) {
      await migrationClient.executeMultiple(readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8"));
    }
  } finally { migrationClient.close(); }
  fixture.db = process.env.MCP_TEST_LIBSQL === "1"
    ? new PrismaClient({ adapter: new PrismaLibSQL({ url }) })
    : new PrismaClient({ datasourceUrl: url });
  for (const id of ["route-owner", "route-outsider", "route-member"]) {
    await fixture.db.user.create({ data: { id, name: id, email: `${id}@example.test`, emailVerified: true } });
  }
  for (const [id, userId] of [["route-workspace", "route-owner"], ["foreign-workspace", "route-outsider"]]) {
    await fixture.db.workspace.create({ data: { id, name: id, ownerId: userId, personalOwnerId: userId } });
  }
});

beforeEach(async () => {
  vi.stubEnv("MONOLOGUE_MODE", "cloud");
  vi.stubEnv("BETTER_AUTH_URL", "https://configured.example.test");
  fixture.context.mockReset();
  fixture.context.mockResolvedValue({ user: { id: "route-owner" }, workspace: { id: "route-workspace" } });
  await fixture.db.action.deleteMany();
  await fixture.db.apiKey.deleteMany();
  await fixture.db.agent.deleteMany();
  await fixture.db.agentConnection.deleteMany();
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await fixture.db?.$disconnect();
  if (directory) rmSync(directory, { recursive: true, force: true });
});

function actionRequest(method: string, token?: string, body?: unknown, query = "") {
  return new NextRequest(`${origin}/api/actions${query}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}
function connectionRequest(endpoint: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${origin}/api/connect/${endpoint}`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin, ...headers }, body: JSON.stringify(body),
  });
}
function createKey(workspaceId = "route-workspace", userId = "route-owner") {
  return createWorkspaceAgentApiKey(workspaceId, "Connected agent", userId);
}
async function startConnection() {
  const response = await requestConnection(connectionRequest("request", { agentName: "Route agent", platform: "Fixture", skillVersion: "0.1.1" }));
  expect(response.status).toBe(201);
  expectPrivate(response);
  const body = await response.json();
  return { ...body, approvalCode: new URL(body.verificationUrl).searchParams.get("code") };
}
async function approve(connection: { requestId: string; approvalCode: string }, scopes?: string, workspaceId?: string) {
  return approveConnection(connectionRequest("approve", { requestId: connection.requestId, approvalCode: connection.approvalCode, ...(scopes && { scopes }), ...(workspaceId && { workspaceId }) }));
}
function poll(connection: { requestId: string; deviceCode: string }) {
  return pollConnection(connectionRequest("poll", { requestId: connection.requestId, deviceCode: connection.deviceCode }));
}
function expectPrivate(response: Response) {
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("pragma")).toBe("no-cache");
}

describe("permanent shared workspace deletion", () => {
  function remove(workspaceId: string, confirmation: unknown, headers: Record<string, string> = {}) {
    return deleteWorkspace(new NextRequest(origin + "/api/workspaces", {
      method: "DELETE",
      headers: { Origin: origin, "Content-Type": "application/json", "x-monologue-workspace": workspaceId, ...headers },
      body: JSON.stringify({ confirmation }),
    }));
  }

  it("requires the explicit target, same origin, signed-in owner and exact name, even with a stale session", async () => {
    const workspace = await createSharedWorkspace("route-owner", "Design team");
    const { id, name } = workspace;
    await fixture.db.workspaceMember.create({ data: { workspaceId: id, userId: "route-member" } });
    const key = await createKey(id);
    expect((await postAction(actionRequest("POST", key.key, report))).status).toBe(201);

    expect((await remove("", name, { Cookie: "monologue-workspace=" + id })).status).toBe(400);
    expect((await remove(id, name, { Origin: "https://other.example.test" })).status).toBe(403);
    expect((await remove(id, name)).status).toBe(403); // Another workspace in the returned context.
    fixture.context.mockResolvedValueOnce(null);
    expect((await remove(id, name, { Authorization: "Bearer " + key.key })).status).toBe(401);
    for (const userId of ["route-member", "route-outsider"]) {
      fixture.context.mockResolvedValueOnce({ user: { id: userId }, workspace, role: "owner" });
      expect((await remove(id, name)).status).toBe(403);
    }
    expect((await remove("route-workspace", "route-workspace")).status).toBe(403);
    fixture.context.mockResolvedValue({ user: { id: "route-owner" }, workspace, role: "owner" });
    for (const value of [undefined, null, 1, "", name.toUpperCase(), name + " "]) {
      expect((await remove(id, value)).status).toBe(400);
    }
    expect(await fixture.db.action.count({ where: { workspaceId: id } })).toBe(1);
    const deleted = await remove(id, name, { Cookie: "monologue-workspace=route-workspace" });
    expect(deleted.status).toBe(200);
    expect(deleted.headers.get("set-cookie")).toBeNull();
  });

  it("rolls back report deletion if the workspace cannot be removed", async () => {
    const workspace = await createSharedWorkspace("route-owner", "Rollback fixture");
    fixture.context.mockResolvedValue({ user: { id: "route-owner" }, workspace, role: "owner" });
    const key = await createKey(workspace.id);
    const reportId = (await (await postAction(actionRequest("POST", key.key, report))).json()).id;
    // Fail the last write on the migrated, disposable database.
    await fixture.db.$executeRaw`CREATE TRIGGER fail_workspace_delete BEFORE DELETE ON "Workspace"
      WHEN OLD.name = 'Rollback fixture' BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await remove(workspace.id, workspace.name, { Cookie: "monologue-workspace=" + workspace.id });
      expect(response.status).toBe(500);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(await response.text()).not.toContain("fixture failure");
      expect(await fixture.db.action.findUnique({ where: { id: reportId } })).toMatchObject({ workspaceId: workspace.id });
      expect((await getActions(actionRequest("GET", key.key))).status).toBe(200);
    } finally {
      log.mockRestore();
      await fixture.db.$executeRaw`DROP TRIGGER fail_workspace_delete`;
    }
    expect((await remove(workspace.id, workspace.name)).status).toBe(200);
  });

  it("erases only the named workspace and its credentials, with no effect on other feeds or billing", async () => {
    const userId = "deletion-owner";
    const db = fixture.db;
    await db.user.create({ data: { id: userId, name: "Jamie", email: "jamie@example.test" } });
    const workspace = await createSharedWorkspace(userId, "Shared studio");
    const { id, name } = workspace;
    const other = await createSharedWorkspace(userId, name);
    fixture.context.mockResolvedValue({ user: { id: userId }, workspace, role: "owner" });
    await db.workspaceMember.create({ data: { workspaceId: id, userId: "route-member" } });
    const subscription = await db.billingAccount.create({ data: { userId, quantity: 2, status: "active", paidThrough: new Date(Date.now() + 86400000) } });
    const key = await createKey(id, userId);
    const teammateKey = await createKey(id, "route-member");
    const otherKey = await createKey(other.id, userId);
    // Identical report identifiers are valid for distinct agents, including same-named teammates.
    for (const credential of [key, teammateKey, otherKey]) {
      expect((await postAction(actionRequest("POST", credential.key, report))).status).toBe(201);
    }
    const { token } = await inviteWorkspaceMember(id, userId, "next@example.test");
    expect(await db.workspaceReportSettings.findUnique({ where: { workspaceId: id } })).toMatchObject({ emailEnabled: true });
    const claim = await startConnection();
    expect((await approve(claim, DEFAULT_AGENT_SCOPES, id)).status).toBe(200);
    const clientId = "workspace-deletion-client";
    const expiresAt = new Date(Date.now() + 60000);
    const grant = { clientId, keyId: key.id, resource: origin + "/mcp", expiresAt };
    await db.mcpOAuthClient.create({ data: { id: clientId, name: "Desktop", redirectUris: [origin], authMethod: "none" } });
    await db.mcpOAuthCode.create({ data: { ...grant, redirectUri: origin, challenge: "sample", codeHash: "delete-code" } });
    await db.mcpOAuthToken.create({ data: { ...grant, accessHash: "delete-access", refreshHash: "delete-refresh", refreshExpiresAt: expiresAt } });

    const response = await remove(id, name, { Cookie: "monologue-workspace=" + id });
    expect(response.status).toBe(200);
    expect(fixture.context).toHaveBeenCalledWith(id);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.cookies.get("monologue-workspace")?.value).toBe("");
    expect(await db.workspace.findUnique({ where: { id } })).toBeNull();
    const where = { workspaceId: id };
    expect(await Promise.all([
      db.action.count({ where }), db.agent.count({ where }), db.apiKey.count({ where }),
      db.workspaceMember.count({ where }), db.workspaceInvitation.count({ where }),
      db.agentConnection.count({ where }), db.workspaceReportSettings.count({ where }),
      db.mcpOAuthCode.count({ where: { keyId: key.id } }), db.mcpOAuthToken.count({ where: { keyId: key.id } }),
    ])).toEqual(Array(9).fill(0));
    expect(await getWorkspaceInvitationInfo(token)).toBeNull();
    expect((await postAction(actionRequest("POST", key.key, report))).status).toBe(401);
    expect((await getActions(actionRequest("GET", teammateKey.key))).status).toBe(401);
    expect((await getActions(actionRequest("GET", otherKey.key))).status).toBe(200);
    expect(await db.action.count({ where: { workspaceId: other.id } })).toBe(1);
    expect(await db.billingAccount.findUnique({ where: { userId } })).toEqual(subscription);
    expect(await db.mcpOAuthClient.count({ where: { id: clientId } })).toBe(1);
    expect((await remove(id, name)).ok).toBe(false);
    expect(await db.workspace.count({ where: { id: other.id } })).toBe(1);
  });
});

describe("agent display names", () => {
  function patch(id: string, name: string, previousName = "Connected agent", workspaceId = "route-workspace", requestOrigin = origin) {
    return rename(new Request(`${origin}/api/agents/${id}/name`, { method: "PATCH",
      headers: { Origin: requestOrigin, "x-monologue-workspace": workspaceId, "Content-Type": "application/json" },
      body: JSON.stringify({ name, previousName }),
    }), { params: Promise.resolve({ agentId: id }) });
  }

  it("shows the current name on old and new receipts, keeps the original identity and accepts retries", async () => {
    const key = await createKey();
    const posted = await (await postAction(actionRequest("POST", key.key, report))).json();
    const before = await fixture.db.action.findUniqueOrThrow({ where: { id: posted.id } });
    const agentId = before.agentId!;
    expect((await patch(agentId, "  Ledger  ")).status).toBe(200);
    expect((await patch(agentId, "Ledger")).status).toBe(200);
    expect((await patch(agentId, "Stale name")).status).toBe(409);
    expect(await fixture.db.action.findUnique({ where: { id: posted.id } })).toEqual(before);
    expect(await fixture.db.agent.findUnique({ where: { id: agentId } })).toMatchObject({ name: "Connected agent", displayName: "Ledger" });
    expect(await (await postAction(actionRequest("POST", key.key, report))).json()).toMatchObject({ id: before.id, duplicate: true });
    await postAction(actionRequest("POST", key.key, { ...report, externalId: "next" }));
    fixture.canRead.mockResolvedValue(true);
    const filtered = await (await getFeed(new Request(`${origin}/api/feed?workspaceId=route-workspace&agent=Ledger&search=Ledger`))).json();
    expect(filtered.actions.map((row: { agentName: string }) => row.agentName)).toEqual(["Ledger", "Ledger"]);
    expect(await readTimeline({ agentName: "Ledger", limit: 25 }, "route-workspace")).toMatchObject({
      actions: [{ agentId, agentName: "Ledger" }, { agentId, agentName: "Ledger" }],
    });
    expect((await patch(agentId, "Connected agent", "Ledger")).status).toBe(200);
    expect(await fixture.db.agent.findUnique({ where: { id: agentId } })).toMatchObject({ displayName: null });
  });

  it("rejects invalid, cross-origin, cross-workspace and non-owner updates", async () => {
    const workspace = await createSharedWorkspace("route-owner", "Agent names test");
    const agent = await fixture.db.agent.create({ data: { workspaceId: workspace.id, name: "Connected agent", connectedByUserId: "route-member" } });
    fixture.context.mockResolvedValue({ user: { id: "route-owner" }, workspace });
    expect((await patch(agent.id, "Other", undefined, workspace.id)).status).toBe(403);
    expect((await patch(agent.id, "Other")).status).toBe(403);
    fixture.context.mockResolvedValue({ user: { id: "route-member" }, workspace });
    expect((await patch(agent.id, "Other", undefined, workspace.id)).status).toBe(403);
    await fixture.db.workspaceMember.create({ data: { workspaceId: workspace.id, userId: "route-member", role: "member" } });
    for (const name of ["  ", "x".repeat(101)]) expect((await patch(agent.id, name, undefined, workspace.id)).status).toBe(400);
    expect((await patch(agent.id, "Other", undefined, workspace.id, "https://other.example")).status).toBe(403);
    expect((await patch(agent.id, "Mine", undefined, workspace.id)).status).toBe(200);
    fixture.context.mockResolvedValue(null);
    expect((await patch(agent.id, "Other", "Mine", workspace.id)).status).toBe(403);
  });
});

describe("browser timeline pages", () => {
  const feed = (query: string) => getFeed(new Request(`${origin}/api/feed?${query}`));

  it("pages through one historical Grok Bot's completed reports within the displayed workspace", async () => {
    fixture.canRead.mockImplementation((id: string) => id === "route-workspace");
    const [shared, regular] = await Promise.all(["Grok Bot", "Codex"].map(name =>
      fixture.db.agent.create({ data: { name, workspaceId: "route-workspace" } })));
    const occurredAt = new Date("2026-12-20T08:00:00Z");
    const since = new Date("2026-12-19T18:00:00Z");
    const common = { ...report, externalId: null, workspaceId: "route-workspace", occurredAt, agentId: shared.id };
    const target = Array.from({ length: 26 }, (_, i) => ({
      ...common, id: `ceo-${i}`, metadata: { grokBotName: i % 2 ? "Monologue CEO" : " Monologue CEO " },
    }));
    await fixture.db.action.createMany({ data: [
      ...target,
      ...Array.from({ length: 100 }, (_, i) => ({
        ...common, id: `other-${i}`, metadata: { grokBotName: i % 2 ? "Monologue CEO team" : "MONOLOGUE CEO" },
        occurredAt: new Date(+occurredAt + 1),
      })),
      { ...common, id: "parent" },
      { ...common, id: "pending-ceo", status: "pending", metadata: { grokBotName: "Monologue CEO" } },
      { ...common, id: "old-ceo", occurredAt: new Date(+since - 1), metadata: { grokBotName: "Monologue CEO" } },
      { ...common, id: "regular", agentId: regular.id },
      { ...common, id: "legacy", agentId: null, agentName: "Codex", metadata: { grokBotName: " @willcheung X Distribution + news & #stats " } },
      { ...common, id: "foreign-ceo", workspaceId: "foreign-workspace", agentId: null, metadata: { grokBotName: "Monologue CEO" } },
    ] });
    const query = new URLSearchParams({
      workspaceId: "route-workspace", agentId: shared.id, grokBotName: "Monologue CEO",
      status: "completed", from: since.toISOString(),
    });
    const first = await (await feed(query.toString())).json();
    expect(first.actions).toHaveLength(25);
    expect(first.actions[0].metadata).toBeNull();
    expect(first.actions[0].agentName).toBe("Monologue CEO · Grok Bot");
    query.set("cursor", first.nextCursor);
    const second = await (await feed(query.toString())).json();
    expect(second.actions).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect([...first.actions, ...second.actions].map((row: { id: string }) => row.id).sort()).toEqual(target.map(row => row.id).sort());

    query.delete("cursor");
    query.set("grokBotName", "");
    const unnamed = await (await feed(query.toString())).json();
    expect(unnamed.actions.map((row: { id: string }) => row.id)).toEqual(["parent"]);
    query.delete("grokBotName");
    query.set("agentId", regular.id);
    const codex = await (await feed(query.toString())).json();
    expect(codex.actions.map((row: { id: string }) => row.id)).toEqual(["regular"]);

    query.delete("agentId");
    query.set("agent", "Codex");
    query.set("grokBotName", "@willcheung X Distribution + news & #stats");
    const legacy = await (await feed(query.toString())).json();
    expect(legacy.actions.map((row: { id: string }) => row.id)).toEqual(["legacy"]);
    query.set("grokBotName", "");
    expect((await (await feed(query.toString())).json()).actions).toEqual([]);
  });

  it("pages through only unresolved failed and pending reports in the exact requested window", async () => {
    fixture.canRead.mockImplementation((id: string) => id === "route-workspace");
    const now = new Date("2026-03-10T12:00:00Z");
    const start = new Date(now.getTime() - 86_400_000);
    const common = { ...report, externalId: null, workspaceId: "route-workspace", occurredAt: start };
    const attention = Array.from({ length: 27 }, (_, i) => ({
      ...common, id: `attention-${i}`, status: i % 2 ? "failed" : "pending", reportedByUserId: "route-owner",
      metadata: { before: "old", after: "new", privateNote: "Only on the receipt" },
    }));
    await fixture.db.action.createMany({ data: [
      ...attention, { ...common, id: "done", reportedByUserId: "route-member" },
      { ...common, id: "too-early", status: "failed", occurredAt: new Date(+start - 1) },
      { ...common, id: "too-late", status: "pending", occurredAt: now },
      { ...common, id: "foreign", status: "failed", workspaceId: "foreign-workspace" },
    ] });
    const query = new URLSearchParams({ workspaceId: "route-workspace", status: "attention",
      from: start.toISOString(), to: new Date(+now - 1).toISOString() });
    const first = await (await feed(query.toString())).json();
    expect(first.actions).toHaveLength(25);
    expect(first.actions[0].metadata).toEqual({ before: "old", after: "new" });
    query.set("cursor", first.nextCursor);
    const last = await (await feed(query.toString())).json();
    expect(last.nextCursor).toBeNull();
    expect([...first.actions, ...last.actions].map(action => action.id).sort()).toEqual(attention.map(row => row.id).sort());
  });

  it("offers individual agent choices only for accessible reports, including namesakes", async () => {
    fixture.canRead.mockImplementation((id: string) => id === "route-workspace");
    for (const person of ["route-owner", "route-member", "route-outsider"]) {
      const workspaceId = person === "route-outsider" ? "foreign-workspace" : "route-workspace";
      await fixture.db.agent.create({ data: { id: person, workspaceId, connectedByUserId: person, name: "Codex",
        actions: { create: { ...report, workspaceId, agentName: "Codex", reportedByUserId: person } } } });
    }
    const response = await feed("workspaceId=route-workspace&view=filters");
    expect(response.headers.get("cache-control")).toContain("no-store");
    const options = await response.json();
    expect(options.agents).toEqual(["Codex"]);
    expect(options.agentChoices).toEqual([
      { id: "route-member", label: "Codex · route-member" },
      { id: "route-owner", label: "Codex · route-owner" },
    ]);
    expect((await feed("workspaceId=foreign-workspace&view=filters")).status).toBe(404);
    const byId = await (await feed("workspaceId=route-workspace&agentId=route-member")).json();
    expect(byId.actions.map((row: { reportedByUser: { name: string } }) => row.reportedByUser.name)).toEqual(["route-member"]);
  });

  it("treats date-only bounds as an inclusive UTC day and preserves exact times", async () => {
    fixture.canRead.mockImplementation((id: string) => id === "route-workspace");
    const rows = ["2026-10-01T23:59:59.999Z", "2026-10-02T00:00:00Z", "2026-10-02T23:59:59.999Z", "2026-10-03T00:00:00Z"];
    await fixture.db.action.createMany({ data: rows.map((date, index) => ({
      ...report, workspaceId: "route-workspace", externalId: null, id: String(index), occurredAt: new Date(date),
    })) });
    const day = await (await feed("workspaceId=route-workspace&from=2026-10-02&to=2026-10-02")).json();
    expect(day.actions.map((row: { id: string }) => row.id)).toEqual(["2", "1"]);
    const exact = await (await feed("workspaceId=route-workspace&from=2026-10-02&to=2026-10-02T00:00:00Z")).json();
    expect(exact.actions.map((row: { id: string }) => row.id)).toEqual(["1"]);
  });

  it("continues through tied dates after deletion and insertion, preserving workspace and search", async () => {
    fixture.canRead.mockImplementation((id: string) => id === "route-workspace");
    const common = { ...report, externalId: null, workspaceId: "route-workspace", occurredAt: new Date("2026-01-01Z"), createdAt: new Date("2026-01-02Z") };
    const ids = Array.from({ length: 50 }, (_, i) => `event-${String(i).padStart(3, "0")}`).reverse();
    await fixture.db.action.createMany({ data: [
      ...ids.map(id => ({ ...common, id })),
      { ...common, id: "foreign", workspaceId: "foreign-workspace" },
      { ...common, id: "unmatched", summary: "Different summary" },
    ] });
    const query = "workspaceId=route-workspace&search=sent+a+message&system=Email";
    const response = await feed(query);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const first = await response.json();
    expect(first.actions.map((row: { id: string }) => row.id)).toEqual(ids.slice(0, 25));
    await fixture.db.action.delete({ where: { id: ids[24] } });
    await fixture.db.action.create({ data: { ...common, id: "newer", createdAt: new Date("2026-01-03Z") } });
    const last = await (await feed(`${query}&cursor=${first.nextCursor}`)).json();
    expect(last.actions.map((row: { id: string }) => row.id)).toEqual(ids.slice(25));
    expect(last.nextCursor).toBeNull();
    expect((await feed(`workspaceId=foreign-workspace&cursor=${first.nextCursor}`)).status).toBe(404);
    expect((await feed(`${query}&cursor=broken`)).status).toBe(400);
    expect((await feed("")).status).toBe(400);
  });
});

describe("REST action routes", () => {
  it.each([undefined, "unknown-fixture-key"])("rejects unauthenticated reads and writes (%s)", async token => {
    const posted = await postAction(actionRequest("POST", token, report));
    const listed = await getActions(actionRequest("GET", token));
    expect(posted.status).toBe(401);
    expect(listed.status).toBe(401);
    for (const response of [posted, listed]) {
      const body = await response.json();
      expect(body).toMatchObject({
        success: false,
        error: "Unauthorized",
        docs: { mcp: ACTION_MCP_URL, apiKey: ACTION_API_KEY_DOCS },
      });
      expect(body.hint).toContain("Authorization: Bearer <MONOLOGUE_API_KEY>");
      expect(body.hint).toContain("https://www.monologue.events/mcp");
      expect(body.hint).toContain("https://www.monologue.events/developers#api-key");
      expect(JSON.stringify(body)).not.toContain(token ?? "unknown-fixture-key");
      expect(JSON.stringify(body)).not.toMatch(/stack|mlg_live_/i);
    }
    expect(await fixture.db.action.count()).toBe(0);
    expect(await fixture.db.agent.count()).toBe(0);
  });

  it("enforces read and write scopes independently", async () => {
    const reader = await createKey();
    await fixture.db.apiKey.update({ where: { id: reader.id }, data: { scopes: ACTION_READ_SCOPE } });
    expect((await postAction(actionRequest("POST", reader.key, report))).status).toBe(403);
    expect((await getActions(actionRequest("GET", reader.key))).status).toBe(200);
    const writer = await createKey();
    await fixture.db.apiKey.update({ where: { id: writer.id }, data: { scopes: ACTION_WRITE_SCOPE } });
    expect((await getActions(actionRequest("GET", writer.key))).status).toBe(403);
    expect((await postAction(actionRequest("POST", writer.key, report))).status).toBe(201);
  });

  it("rejects revoked keys for both methods", async () => {
    const key = await createKey();
    await fixture.db.apiKey.update({ where: { id: key.id }, data: { revokedAt: new Date() } });
    expect((await postAction(actionRequest("POST", key.key, report))).status).toBe(401);
    expect((await getActions(actionRequest("GET", key.key))).status).toBe(401);
    expect(await fixture.db.action.count()).toBe(0);
  });

  it.each([
    { ...report, summary: "" }, { ...report, workspaceId: "foreign-workspace" },
    { ...report, currency: "123", value: 1 }, { ...report, currency: "US$" },
    { ...report, url: "data:text/plain,example" }, { ...report, url: "https://user:pass@example.test/receipt" },
    { ...report, status: "attention" },
  ])("rejects invalid or forged payloads without storing them", async input => {
    const key = await createKey();
    const response = await postAction(actionRequest("POST", key.key, input));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false, error: "Invalid action", docs: ACTION_API_DOCS });
    expect(await fixture.db.action.count()).toBe(0);
  });

  it("returns schema-derived allowed values and an example for invalid action fields", async () => {
    const key = await createKey();
    const response = await postAction(actionRequest("POST", key.key, { category: "research", status: "attention" }));
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body).toMatchObject({
      success: false,
      error: "Invalid action",
      docs: "https://www.monologue.events/developers",
      example: MINIMAL_ACTION_EXAMPLE,
    });
    expect(body.issues.agentName).toBeDefined();
    expect(body.allowedValues.category).toEqual([...CATEGORIES]);
    expect(body.allowedValues.status).toEqual([...STATUSES]);
    expect(await fixture.db.action.count()).toBe(0);
  });

  it("returns a useful 400 for malformed JSON", async () => {
    const key = await createKey();
    const response = await postAction(new NextRequest(`${origin}/api/actions`, {
      method: "POST", headers: { Authorization: `Bearer ${key.key}`, "Content-Type": "application/json" }, body: "{",
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: "Request body must be valid JSON",
      example: MINIMAL_ACTION_EXAMPLE,
      docs: ACTION_API_DOCS,
    });
    expect(await fixture.db.action.count()).toBe(0);
  });

  it("returns allowed values when GET filters use an unknown category or status", async () => {
    const key = await createKey();
    const response = await getActions(actionRequest("GET", key.key, undefined, "?category=research&status=attention"));
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body).toMatchObject({ success: false, error: "Invalid query", docs: ACTION_API_DOCS });
    expect(body.allowedValues.category).toEqual([...CATEGORIES]);
    expect(body.allowedValues.status).toEqual([...STATUSES]);
  });

  it("assigns workspace, agent, person, and provenance from the credential", async () => {
    const key = await createKey();
    const foreign = await createKey("foreign-workspace", "route-outsider");
    const foreignAgent = await fixture.db.apiKey.findUniqueOrThrow({ where: { id: foreign.id } });
    const response = await postAction(actionRequest("POST", key.key, {
      ...report, agentId: foreignAgent.agentId, source: "verified",
    }, "?workspaceId=foreign-workspace"));
    expect(response.status).toBe(201);
    const body = await response.json();
    const storedKey = await fixture.db.apiKey.findUniqueOrThrow({ where: { id: key.id } });
    expect(await fixture.db.action.findUniqueOrThrow({ where: { id: body.id } })).toMatchObject({
      workspaceId: "route-workspace", agentId: storedKey.agentId, agentName: "Connected agent",
      reportedByKeyId: key.id, reportedByUserId: "route-owner", source: "self_reported",
    });
  });

  it("returns the original receipt on retry while keeping other workspaces separate", async () => {
    const key = await createKey();
    const first = await postAction(actionRequest("POST", key.key, report));
    const firstBody = await first.json();
    const retry = await postAction(actionRequest("POST", key.key, { ...report, summary: "Changed retry text" }));
    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ success: true, id: firstBody.id, duplicate: true });
    expect((await fixture.db.action.findUniqueOrThrow({ where: { id: firstBody.id } })).summary).toBe(report.summary);
    const foreign = await createKey("foreign-workspace", "route-outsider");
    const other = await postAction(actionRequest("POST", foreign.key, report));
    expect(other.status).toBe(201);
    expect((await other.json()).id).not.toBe(firstBody.id);
    expect(await fixture.db.action.count()).toBe(2);
  });

  it("filters and sorts only the authenticated workspace's actions", async () => {
    const key = await createKey();
    for (const [externalId, system, occurredAt] of [
      ["earlier", "Email", "2026-10-01T12:00:00Z"],
      ["later", "Email", "2026-10-02T12:00:00Z"],
      ["other-system", "Calendar", "2026-10-03T12:00:00Z"],
    ]) expect((await postAction(actionRequest("POST", key.key, { ...report, externalId, system, occurredAt }))).status).toBe(201);
    const foreign = await createKey("foreign-workspace", "route-outsider");
    await postAction(actionRequest("POST", foreign.key, { ...report, externalId: "foreign", occurredAt: "2026-10-04T12:00:00Z" }));
    const response = await getActions(actionRequest("GET", key.key, undefined, "?workspaceId=foreign-workspace&system=Email&category=communication&status=completed&search=message"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.actions.map((action: { externalId: string }) => action.externalId)).toEqual(["later", "earlier"]);
    expect(body.actions.every((action: { workspaceId: string }) => action.workspaceId === "route-workspace")).toBe(true);
  });

  it("reports and filters social actions separately from communication", async () => {
    const key = await createKey();
    const foreign = await createKey("foreign-workspace", "route-outsider");
    const social = { ...report, category: "social", verb: "Published", summary: "Fixture: published a post", system: "LinkedIn", externalId: "fixture-social" };
    expect((await postAction(actionRequest("POST", key.key, report))).status).toBe(201);
    const created = await postAction(actionRequest("POST", key.key, social));
    expect(created.status).toBe(201);
    const { id } = await created.json();
    expect((await postAction(actionRequest("POST", foreign.key, social))).status).toBe(201);

    const response = await getActions(actionRequest("GET", key.key, undefined, "?category=social"));
    expect(response.status).toBe(200);
    expect((await response.json()).actions).toEqual([
      expect.objectContaining({ id, category: "social", system: "LinkedIn" }),
    ]);
  });

  it("preserves single-user ingestion and server-owned provenance", async () => {
    vi.stubEnv("MONOLOGUE_MODE", "single-user");
    vi.stubEnv("MONOLOGUE_API_KEY", "synthetic-local-ingestion-key");
    const response = await postAction(actionRequest("POST", "synthetic-local-ingestion-key", { ...report, source: "observed" }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(await fixture.db.action.findUniqueOrThrow({ where: { id: body.id } })).toMatchObject({
      workspaceId: "local", agentName: report.agentName, source: "self_reported", reportedByKeyId: null, reportedByUserId: null,
    });
    expect((await getActions(actionRequest("GET", "synthetic-local-ingestion-key"))).status).toBe(200);
  });
});

describe("automatic agent connection routes", () => {
  it("keeps automatic connection unavailable in single-user mode", async () => {
    vi.stubEnv("MONOLOGUE_MODE", "single-user");
    for (const handler of [requestConnection, approveConnection, pollConnection]) {
      const response = await handler(connectionRequest("request", {}));
      expect(response.status).toBe(404);
      expectPrivate(response);
    }
    expect(await fixture.db.agentConnection.count()).toBe(0);
  });

  it("uses the configured verification origin and stores only hashed codes", async () => {
    const connection = await startConnection();
    const verification = new URL(connection.verificationUrl);
    expect(verification.origin).toBe("https://configured.example.test");
    expect(verification.pathname).toBe("/connect");
    expect(verification.searchParams.get("request")).toBe(connection.requestId);
    expect(connection).toMatchObject({ expiresIn: 600, interval: 2 });
    expect(connection.apiKey).toBeUndefined();
    const stored = await fixture.db.agentConnection.findUniqueOrThrow({ where: { id: connection.requestId } });
    const hash = (value: string) => createHash("sha256").update(value).digest("hex");
    expect(stored).toMatchObject({ deviceCodeHash: hash(connection.deviceCode), approvalCodeHash: hash(connection.approvalCode), status: "pending" });
    expect(await fixture.db.apiKey.count()).toBe(0);
    expectPrivate(await poll(connection));
  });

  it("rejects malformed JSON and untrusted fields before creating a request", async () => {
    for (const input of [{ agentName: "" }, { agentName: "Fixture", workspaceId: "foreign-workspace" }]) {
      expect((await requestConnection(connectionRequest("request", input))).status).toBe(400);
    }
    expect((await requestConnection(new Request(`${origin}/api/connect/request`, { method: "POST", body: "{" }))).status).toBe(400);
    expect(await fixture.db.agentConnection.count()).toBe(0);
  });

  it("returns pending, then a usable key exactly once after explicit approval", async () => {
    const connection = await startConnection();
    const pending = await poll(connection);
    expect(pending.status).toBe(202);
    expect(await pending.json()).toEqual({ success: false, status: "authorization_pending" });
    expect(await fixture.db.apiKey.count()).toBe(0);
    const approval = await approve(connection, DEFAULT_AGENT_SCOPES);
    expect(approval.status).toBe(200);
    expect(await approval.json()).toEqual({ success: true, status: "approved" });
    expectPrivate(approval);
    expect(await fixture.db.apiKey.count()).toBe(0);
    const claimed = await poll(connection);
    expect(claimed.status).toBe(200);
    expectPrivate(claimed);
    const body = await claimed.json();
    expect(body).toMatchObject({ success: true, status: "connected", agentName: "Route agent" });
    expect(await fixture.db.apiKey.findUniqueOrThrow({ where: { id: body.keyId } })).toMatchObject({
      workspaceId: "route-workspace", createdByUserId: "route-owner", scopes: DEFAULT_AGENT_SCOPES,
      keyHash: createHash("sha256").update(body.apiKey).digest("hex"),
    });
    expect((await postAction(actionRequest("POST", body.apiKey, report))).status).toBe(201);
    expect((await getActions(actionRequest("GET", body.apiKey))).status).toBe(200);
    const repeated = await poll(connection);
    expect(repeated.status).toBe(410);
    expect(await repeated.json()).toMatchObject({ status: "claimed" });
    expect((await approve(connection)).status).toBe(409);
    expect(await fixture.db.apiKey.count()).toBe(1);
  });

  it("preserves reporting-only permissions for older approval forms", async () => {
    const connection = await startConnection();
    expect((await approve(connection)).status).toBe(200);
    const { apiKey } = await (await poll(connection)).json();
    expect((await postAction(actionRequest("POST", apiKey, report))).status).toBe(201);
    expect((await getActions(actionRequest("GET", apiKey))).status).toBe(403);
  });

  it("requires a session, same-origin approval, and access to the explicit destination", async () => {
    const connection = await startConnection();
    fixture.context.mockResolvedValueOnce(null);
    expect((await approve(connection)).status).toBe(401);
    expect((await approveConnection(connectionRequest("approve", connection, { Origin: "https://foreign.example.test" }))).status).toBe(403);
    expect((await approve(connection, DEFAULT_AGENT_SCOPES, "foreign-workspace")).status).toBe(403);
    expect((await fixture.db.agentConnection.findUniqueOrThrow({ where: { id: connection.requestId } })).status).toBe("pending");
    expect(await fixture.db.apiKey.count()).toBe(0);
  });

  it("rejects unknown permissions and forged approval codes", async () => {
    const connection = await startConnection();
    expect((await approve(connection, "admin")).status).toBe(400);
    expect((await approve({ ...connection, approvalCode: "incorrect-fixture-code" })).status).toBe(404);
    expect((await fixture.db.agentConnection.findUniqueOrThrow({ where: { id: connection.requestId } })).status).toBe("pending");
  });

  it("distinguishes invalid polling requests, wrong codes, and expired links", async () => {
    const connection = await startConnection();
    expect((await pollConnection(connectionRequest("poll", { requestId: connection.requestId, deviceCode: "short" }))).status).toBe(400);
    const wrong = await poll({ ...connection, deviceCode: "x".repeat(43) });
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toMatchObject({ status: "invalid" });
    await fixture.db.agentConnection.update({ where: { id: connection.requestId }, data: { expiresAt: new Date(0) } });
    expect((await approve(connection)).status).toBe(410);
    const expired = await poll(connection);
    expect(expired.status).toBe(410);
    expect(await expired.json()).toMatchObject({ status: "expired" });
    expect(await fixture.db.apiKey.count()).toBe(0);
  });

  it("binds the claimed key to the approved destination regardless of the active browser workspace", async () => {
    const shared = await createSharedWorkspace("route-owner", "Explicit destination");
    const connection = await startConnection();
    expect((await approve(connection, DEFAULT_AGENT_SCOPES, shared.id)).status).toBe(200);
    const body = await (await poll(connection)).json();
    expect((await postAction(actionRequest("POST", body.apiKey, report))).status).toBe(201);
    expect((await fixture.db.action.findFirstOrThrow()).workspaceId).toBe(shared.id);
    expect(fixture.context).toHaveBeenCalledTimes(1);
  });

  it("blocks future REST access and pending claims when a member is removed", async () => {
    const shared = await createSharedWorkspace("route-owner", "Removal fixture");
    await fixture.db.workspaceMember.create({ data: { workspaceId: shared.id, userId: "route-member" } });
    fixture.context.mockResolvedValue({ user: { id: "route-member" }, workspace: { id: shared.id } });
    const connected = await startConnection();
    await approve(connected, DEFAULT_AGENT_SCOPES);
    const { apiKey } = await (await poll(connected)).json();
    expect((await postAction(actionRequest("POST", apiKey, report))).status).toBe(201);
    const unclaimed = await startConnection();
    await approve(unclaimed, DEFAULT_AGENT_SCOPES);
    await removeWorkspaceMember(shared.id, "route-owner", "route-member");
    expect((await getActions(actionRequest("GET", apiKey))).status).toBe(401);
    expect((await postAction(actionRequest("POST", apiKey, { ...report, externalId: "after-removal" }))).status).toBe(401);
    expect((await poll(unclaimed)).status).toBe(410);
    expect(await fixture.db.apiKey.count()).toBe(1);
    expect(await fixture.db.action.count()).toBe(1);
  });
});


describe("agent deletion", () => {
  it("requires the displayed workspace and permission, preserves history, and revokes the agent's key", async () => {
    const key = await createKey();
    const agent = await fixture.db.apiKey.findUniqueOrThrow({ where: { id: key.id }, select: { agentId: true } });
    const id = agent.agentId!;
    const receipt = await postAction(actionRequest("POST", key.key, report));
    expect(receipt.status).toBe(201);
    const savedId = (await receipt.json()).id;
    const remove = (workspaceId = "route-workspace", site = origin) => deleteAgentRoute(
      new Request(origin + "/api/agents/" + id, { method: "DELETE", headers: { Origin: site, "x-monologue-workspace": workspaceId } }),
      { params: Promise.resolve({ agentId: id }) },
    );

    expect((await remove("foreign-workspace")).status).toBe(403);
    expect((await remove("route-workspace", "https://different.example.test")).status).toBe(403);
    fixture.context.mockResolvedValueOnce({ user: { id: "route-outsider" }, workspace: { id: "route-workspace" } });
    expect((await remove()).status).toBe(403);
    expect((await remove()).status).toBe(200);
    expect((await remove()).status).toBe(200);
    expect((await postAction(actionRequest("POST", key.key, { ...report, externalId: "another" }))).status).toBe(401);
    expect((await getActions(actionRequest("GET", key.key))).status).toBe(401);
    expect(await fixture.db.action.findUnique({ where: { id: savedId } })).toMatchObject({ agentId: id });
    const replacement = await createKey();
    expect(await fixture.db.apiKey.findUnique({ where: { id: replacement.id } })).not.toMatchObject({ agentId: id });
  });
});

describe("hosted billing", () => {
  const owner = "billing-fixture-owner";
  const personal = "billing-fixture-personal";
  const other = "billing-fixture-other";
  const overflow = "billing-fixture-overflow";
  const secret = "whsec_local_fixture";
  const price = "price_local_fixture";

  beforeEach(async () => {
    vi.stubEnv("MONOLOGUE_BILLING_ENABLED", "1");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_disposable");
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "pk_test_disposable");
    vi.stubEnv("STRIPE_AGENT_PRICE_ID", price);
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", secret);
    stripeFixture.retrieve.mockReset();
    stripeFixture.create.mockReset();
    stripeFixture.createCustomer.mockReset();
    stripeFixture.update.mockReset();
    stripeFixture.preview.mockReset();
    await fixture.db.user.deleteMany({ where: { id: owner } });
    await fixture.db.user.create({ data: { id: owner, name: owner, email: `${owner}@example.test`, emailVerified: true } });
    await fixture.db.workspace.createMany({ data: [
      { id: personal, name: "Personal", ownerId: owner, personalOwnerId: owner, kind: "personal" },
      { id: other, name: "Second", ownerId: owner, kind: "shared", createdAt: new Date("2026-01-02Z") },
      { id: overflow, name: "Third", ownerId: owner, kind: "shared", createdAt: new Date("2026-01-03Z") },
    ] });
    fixture.context.mockResolvedValue({ user: { id: owner, email: `${owner}@example.test` }, workspace: { id: personal } });
    fixture.canRead.mockImplementation(id => id === personal || id === other || id === overflow);
  });

  function billingRequest(action: Record<string, unknown>, requestOrigin = origin) {
    return billing(new Request(`${origin}/api/billing`, {
      method: "POST", headers: { Origin: requestOrigin, "Content-Type": "application/json" }, body: JSON.stringify(action),
    }));
  }

  function webhook(type: string, object: object, valid = true) {
    const sdk = new Stripe("sk_test_disposable");
    const payload = JSON.stringify({ id: "evt_local_fixture", type, data: { object } });
    const signature = sdk.webhooks.generateTestHeaderString({ payload, secret: valid ? secret : "whsec_wrong" });
    return stripeWebhook(new Request(`${origin}/api/billing/webhook`, { method: "POST", headers: { "Stripe-Signature": signature }, body: payload }));
  }

  it("keeps reporting enabled while excluding locked rows, filter values, and summaries across read paths", async () => {
    const keys = [];
    for (const [index, workspaceId] of [personal, other, personal, personal, overflow].entries()) {
      const key = await createWorkspaceAgentApiKey(workspaceId, `Billing fixture ${index}`, owner);
      const credential = await fixture.db.apiKey.findUniqueOrThrow({ where: { id: key.id } });
      await fixture.db.agent.update({ where: { id: credential.agentId! }, data: { feedEligibleAt: new Date(Date.UTC(2026, 0, index + 1)) } });
      const response = await postAction(actionRequest("POST", key.key, { ...report, system: `Fixture system ${index}`, project: `Fixture project ${index}`,
        status: index === 3 ? "failed" : "completed" }));
      expect(response.status).toBe(201);
      keys.push(key.key);
    }
    expect(await fixture.db.action.count({ where: { workspaceId: { in: [personal, other, overflow] } } })).toBe(5);
    expect((await (await getActions(actionRequest("GET", keys[3]))).json()).actions.map((row: { system: string }) => row.system).sort())
      .toEqual(["Fixture system 0", "Fixture system 2"]);
    expect((await (await getActions(actionRequest("GET", keys[3], undefined, "?system=Fixture+system+3"))).json()).actions).toEqual([]);
    expect((await (await getActions(actionRequest("GET", keys[4]))).json()).actions).toEqual([]);
    expect((await readTimeline({ limit: 25 }, personal)).actions.map(row => row.system).sort())
      .toEqual(["Fixture system 0", "Fixture system 2"]);
    expect((await readTimeline({ limit: 25, system: "Fixture system 3" }, personal)).actions).toEqual([]);
    expect((await readTimeline({ open: true, limit: 25 }, personal)).actions).toEqual([]);
    const lockedBrief = await loadMorningBrief(personal, await (await import("@/lib/billing-access")).workspaceFeedAccess(personal));
    expect(lockedBrief.failed).toEqual([]);
    expect(lockedBrief.doneCount).toBe(2);
    expect((await (await getFeed(new Request(`${origin}/api/feed?workspaceId=${personal}`))).json()).actions).toHaveLength(2);
    const options = await feedOptions(personal);
    expect(options.projects).toEqual(["Fixture project 0", "Fixture project 2"]);
    expect(options.agentChoices.map(choice => choice.label)).toEqual([`Billing fixture 0 · ${owner}`, `Billing fixture 2 · ${owner}`]);
    expect((await feedOptions(overflow)).agentChoices).toEqual([]);
    const review = () => getFeed(new Request(`${origin}/api/feed?workspaceId=${personal}&status=attention`)).then(response => response.json());
    expect((await review()).actions).toEqual([]);
    const capture = new Date(Date.now() + 1000);
    expect(await getWeeklyLedger(personal, capture)).toMatchObject({ totalChanges: 2, failedAttempts: 0 });
    expect((await listAgentSummaries(personal)).filter(row => row.feedAccess === "locked").map(row => row.name)).toEqual(["Billing fixture 3"]);
    await expect(createSharedWorkspace(owner, "Over the free limit")).rejects.toThrow(/your included workspaces/);

    await fixture.db.billingAccount.create({ data: {
      userId: owner, status: "active", quantity: 2, paidThrough: new Date(Date.now() + 60000),
    } });
    expect((await readTimeline({ limit: 25 }, personal)).actions).toHaveLength(3);
    expect((await review()).actions).toHaveLength(1);
    expect(await getWeeklyLedger(personal, capture)).toMatchObject({ totalChanges: 2, failedAttempts: 1 });
    expect((await listAgentSummaries(personal)).some(row => row.feedAccess === "locked")).toBe(false);
    expect((await readTimeline({ limit: 25 }, overflow)).actions).toHaveLength(1);
    await expect(createSharedWorkspace(owner, "Paid workspace")).resolves.toMatchObject({ ownerId: owner });
    await fixture.db.billingAccount.update({ where: { userId: owner }, data: { cancelAtPeriodEnd: true } });
    expect((await readTimeline({ limit: 25 }, overflow)).actions).toHaveLength(1);
    await fixture.db.billingAccount.update({ where: { userId: owner }, data: { paidThrough: new Date(Date.now() - 1000) } });
    expect((await readTimeline({ limit: 25 }, overflow)).actions).toHaveLength(0);
    expect(await fixture.db.action.count({ where: { workspaceId: overflow } })).toBe(1);
  });

  it("frees an agent's feed slot while keeping reports subject to their original plan access", async () => {
    const agents = [];
    for (const index of [0, 1, 2, 3, 4]) {
      const name = "Retirement fixture " + index;
      const key = await createWorkspaceAgentApiKey(personal, name, owner);
      const { agentId } = await fixture.db.apiKey.findUniqueOrThrow({ where: { id: key.id } });
      await fixture.db.agent.update({ where: { id: agentId! }, data: { feedEligibleAt: new Date(Date.UTC(2026, 0, index + 1)) } });
      expect((await postAction(actionRequest("POST", key.key, { ...report, system: name }))).status).toBe(201);
      agents.push(agentId!);
    }

    await fixture.db.billingAccount.create({ data: { userId: owner, status: "active", quantity: 1, paidThrough: new Date(Date.now() + 60000) } });
    expect((await (await billingRequest({ action: "refresh" })).json())).toMatchObject({ agents: 5, quantity: 2 });
    for (const agentId of [agents[3], agents[0]]) {
      const response = await deleteAgentRoute(
        new Request(origin + "/api/agents/" + agentId, { method: "DELETE", headers: { Origin: origin, "x-monologue-workspace": personal } }),
        { params: Promise.resolve({ agentId }) },
      );
      expect(response.status).toBe(200);
    }
    expect((await (await billingRequest({ action: "refresh" })).json())).toMatchObject({ agents: 3, quantity: 1, billedQuantity: 1 });
    expect((await readTimeline({ limit: 25 }, personal)).actions).toHaveLength(5);
    await fixture.db.billingAccount.update({ where: { userId: owner }, data: { status: "canceled" } });
    expect((await readTimeline({ limit: 25 }, personal)).actions.map(action => action.agentId)).toEqual(expect.arrayContaining([agents[0], agents[4]]));
    expect((await readTimeline({ limit: 25 }, personal)).actions.map(action => action.agentId)).not.toContain(agents[3]);
    expect(await fixture.db.action.count({ where: { agentId: { in: agents } } })).toBe(5);
  });

  it("preserves prelaunch feeds, workspaces and unattributed history without charging for them", async () => {
    await fixture.db.workspace.updateMany({ where: { ownerId: owner }, data: { billingLegacyAccess: true } });
    const rows = [personal, other, personal, overflow, personal, personal].map((workspaceId, i) => ({
      id: `legacy-billing-agent-${i}`, name: `Rollout agent ${i}`, workspaceId,
      billingLegacyAccess: i < 4, feedEligibleAt: new Date(Date.UTC(2026, 0, i + 1)),
    }));
    await fixture.db.agent.createMany({ data: rows });
    for (const row of rows) await fixture.db.action.create({ data: { ...report, externalId: null,
      workspaceId: row.workspaceId, agentId: row.id, agentName: row.name, system: row.name,
    } });
    for (const [name, billingLegacyHistory] of [["Old unlinked report", true], ["New unlinked report", false]] as const) {
      await fixture.db.action.create({ data: { ...report, externalId: null, workspaceId: overflow,
        agentName: name, system: name, billingLegacyHistory,
      } });
    }
    const active = async (workspaceId: string) => (await readTimeline({ limit: 25 }, workspaceId)).actions.map(row => row.system).sort();
    expect(await active(personal)).toEqual(["Rollout agent 0", "Rollout agent 2"]);
    expect(await active(overflow)).toEqual(["Old unlinked report", "Rollout agent 3"]);
    expect(await (await billingRequest({ action: "refresh" })).json()).toMatchObject({ includedAgents: 4, includedWorkspaces: 3, quantity: 2 });
    await expect(createSharedWorkspace(owner, "Future workspace")).rejects.toThrow(/your included workspaces/);
    await fixture.db.billingAccount.create({ data: { userId: owner, status: "active", quantity: 2, paidThrough: new Date(Date.now() + 60000) } });
    expect(await active(personal)).toHaveLength(4);
    await fixture.db.billingAccount.update({ where: { userId: owner }, data: { status: "canceled" } });
    expect(await active(personal)).toHaveLength(2);
    expect(await active(overflow)).toHaveLength(2);
  });

  it("authorizes the reviewed amount for the owner and only projects paid Stripe state", async () => {
    const checkoutId = "sub_local_fixture";
    const customerId = "cus_local_fixture";
    const invoice = { id: "in_fixture", status: "open", confirmation_secret: { client_secret: "pi_fixture_secret" } };
    const subscription = {
      id: checkoutId, customer: customerId, status: "incomplete", metadata: {} as Record<string, string>,
      latest_invoice: invoice, cancel_at_period_end: false, default_payment_method: { card: { last4: "4242" } },
      items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 3600, quantity: 1,
        price: { id: price, unit_amount: 200, currency: "usd", recurring: { interval: "month", interval_count: 1, usage_type: "licensed" } } }] },
    };
    stripeFixture.createCustomer.mockResolvedValue({ id: customerId });
    stripeFixture.create.mockImplementation(({ metadata }) => {
      subscription.metadata = metadata;
      return Promise.resolve(subscription);
    });
    stripeFixture.retrieve.mockImplementation(() => Promise.resolve(subscription));
    expect((await billingRequest({ action: "subscribe", quantity: 1 }, "https://foreign.example")).status).toBe(403);
    fixture.context.mockResolvedValueOnce(null);
    expect((await billingRequest({ action: "subscribe", quantity: 1 })).status).toBe(401);
    expect((await billingRequest({ action: "subscribe", quantity: 50 })).status).toBe(409);
    expect(stripeFixture.create).not.toHaveBeenCalled();
    const begin = await billingRequest({ action: "subscribe", quantity: 1 });
    expect(begin.status).toBe(200);
    expect(begin.headers.get("cache-control")).toContain("no-store");
    expect(await begin.json()).toEqual({ clientSecret: "pi_fixture_secret" });
    expect((await billingRequest({ action: "subscribe", quantity: 1 })).status).toBe(200);
    expect(stripeFixture.create).toHaveBeenCalledTimes(1);
    expect(await fixture.db.billingAccount.findUnique({ where: { userId: owner } })).toMatchObject({ status: "incomplete", quantity: 0 });
    expect((await webhook("customer.subscription.updated", subscription, false)).status).toBe(400);
    subscription.status = "active";
    invoice.status = "paid";
    expect((await webhook("customer.subscription.updated", subscription)).status).toBe(200);
    expect((await webhook("customer.subscription.updated", { ...subscription, status: "incomplete" })).status).toBe(200);
    expect(await fixture.db.billingAccount.findUnique({ where: { userId: owner } })).toMatchObject({ status: "active", quantity: 1, cardLast4: "4242" });
    expect((await billingRequest({ action: "subscribe", quantity: 1 })).status).toBe(409);
    expect(stripeFixture.create).toHaveBeenCalledTimes(1);
  });

  it("rechecks paid feed access after signed renewal, duplicate and cancellation events", async () => {
    const subscription = {
      id: "sub_renewal", customer: "cus_renewal", status: "past_due", cancel_at_period_end: false,
      latest_invoice: { status: "open" },
      items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 3600, quantity: 1,
        price: { id: price, unit_amount: 200, currency: "usd", recurring: { interval: "month", interval_count: 1, usage_type: "licensed" } } }] },
    };
    const invoice = { customer: subscription.customer, parent: { subscription_details: { subscription: subscription.id } } };
    stripeFixture.retrieve.mockResolvedValue(subscription);
    await fixture.db.billingAccount.create({ data: {
      userId: owner, stripeCustomerId: subscription.customer, stripeSubscriptionId: subscription.id,
      status: "active", quantity: 1, paidThrough: new Date(Date.now() - 60_000),
    } });
    const key = await createWorkspaceAgentApiKey(overflow, "Renewal agent", owner);
    expect((await postAction(actionRequest("POST", key.key, report))).status).toBe(201);
    const expectVisible = async (visible: boolean) => {
      const response = await getFeed(new Request(`${origin}/api/feed?workspaceId=${overflow}`));
      expect(response.status).toBe(200);
      expect((await response.json()).actions).toHaveLength(visible ? 1 : 0);
      expect((await feedOptions(overflow)).systems).toEqual(visible ? [report.system] : []);
      expect((await listAgentSummaries(overflow)).map(agent => agent.feedAccess === "locked")).toEqual([!visible]);
    };
    expect((await webhook("invoice.payment_failed", invoice)).status).toBe(200);
    await expectVisible(false);
    subscription.status = "active";
    subscription.latest_invoice.status = "paid";
    expect((await webhook("invoice.paid", invoice)).status).toBe(200);
    expect((await webhook("invoice.paid", invoice)).status).toBe(200);
    await expectVisible(true);
    subscription.status = "canceled";
    expect((await webhook("customer.subscription.deleted", subscription)).status).toBe(200);
    await expectVisible(false);
    // A late invoice delivery must reconcile with the current canceled subscription.
    expect((await webhook("invoice.paid", invoice)).status).toBe(200);
    await expectVisible(false);
  });

  it("accepts a fresh upgrade after the prior payment invoice was voided", async () => {
    const now = Math.floor(Date.now() / 1000);
    const item = { id: "si_retry_fixture", quantity: 1, current_period_start: now - 3600, current_period_end: now + 86400,
      price: { id: price, unit_amount: 200, currency: "usd", recurring: { interval: "month", interval_count: 1, usage_type: "licensed" } } };
    const invoice = { id: "in_original", status: "paid", confirmation_secret: { client_secret: "pi_upgrade_fixture_secure" } };
    const subscription = { id: "sub_retry_fixture", customer: "cus_retry_fixture", status: "active", metadata: {},
      latest_invoice: invoice, pending_update: null as { expires_at: number } | null, cancel_at_period_end: false, items: { data: [item] } };
    await fixture.db.billingAccount.create({ data: {
      userId: owner, stripeCustomerId: subscription.customer, stripeSubscriptionId: subscription.id, status: "active",
      quantity: 1, paidThrough: new Date(item.current_period_end * 1000),
    } });
    for (let i = 0; i < 5; i++) {
      await fixture.db.agent.create({ data: { workspaceId: personal, name: `Upgrade fixture ${i}`, feedEligibleAt: new Date() } });
    }
    stripeFixture.retrieve.mockResolvedValue(subscription);
    stripeFixture.preview.mockResolvedValue({ starting_balance: 0, lines: { data: [
      { amount: 200, parent: { subscription_item_details: { proration: true } } },
    ] } });
    const seen = new Set<string>();
    stripeFixture.update.mockImplementation((_id, _params, { idempotencyKey }) => {
      if (seen.has(idempotencyKey)) throw new Stripe.errors.StripeIdempotencyError({ type: "idempotency_error", message: "Key already used by another upgrade attempt" });
      seen.add(idempotencyKey);
      if (seen.size === 1) {
        invoice.id = "in_failed_upgrade";
        invoice.status = "open";
        subscription.pending_update = { expires_at: now + 3600 };
      } else {
        invoice.id = "in_retried_upgrade";
        invoice.status = "paid";
        item.quantity = 2;
      }
      return Promise.resolve(subscription);
    });
    const first = await billingRequest({ action: "upgrade", quantity: 2, at: now - 20, amount: 200 });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ pending: true });
    expect((await fixture.db.billingAccount.findUniqueOrThrow({ where: { userId: owner } })).quantity).toBe(1);

    subscription.pending_update = null;
    invoice.status = "void";
    const again = await billingRequest({ action: "upgrade", quantity: 2, at: now - 10, amount: 200 });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ clientSecret: null, pending: false });
    expect((await fixture.db.billingAccount.findUniqueOrThrow({ where: { userId: owner } })).quantity).toBe(2);
  });
});

describe("needs you reporting, open timeline, and triage", () => {
  function triageRequest(id: string, body: unknown, workspaceId = "route-workspace", headers: Record<string, string> = {}) {
    return triageActionRoute(new Request(`${origin}/api/actions/${id}/triage`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json", "x-monologue-workspace": workspaceId, ...headers },
      body: JSON.stringify(body),
    }), { params: Promise.resolve({ id }) });
  }

  it("stores needs_you only on pending reports and resolves an earlier open pending item without breaking retries", async () => {
    const key = await createKey();
    const pending = await postAction(actionRequest("POST", key.key, {
      ...report, status: "pending", attention: "needs_you", externalId: "needs-approval", summary: "Waiting for approval",
    }));
    expect(pending.status).toBe(201);
    const pendingId = (await pending.json()).id;
    expect(await fixture.db.action.findUniqueOrThrow({ where: { id: pendingId } })).toMatchObject({
      status: "pending", attention: "needs_you", triageState: null,
    });
    const ignored = await postAction(actionRequest("POST", key.key, {
      ...report, status: "completed", attention: "needs_you", externalId: "completed-ignore-attention",
    }));
    expect(ignored.status).toBe(201);
    expect((await fixture.db.action.findUniqueOrThrow({ where: { id: (await ignored.json()).id } })).attention).toBeNull();

    const finished = await postAction(actionRequest("POST", key.key, {
      ...report, status: "completed", externalId: "approval-finished", resolvesExternalId: "needs-approval",
      summary: "Approval finished",
    }));
    expect(finished.status).toBe(201);
    const finishedId = (await finished.json()).id;
    expect(await fixture.db.action.findUniqueOrThrow({ where: { id: pendingId } })).toMatchObject({
      status: "pending", attention: "needs_you", summary: "Waiting for approval",
      triageState: "resolved", resolvedByActionId: finishedId,
    });
    const retry = await postAction(actionRequest("POST", key.key, {
      ...report, status: "completed", externalId: "approval-finished", resolvesExternalId: "needs-approval",
      summary: "Changed retry text",
    }));
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ success: true, id: finishedId, duplicate: true });
    expect(await fixture.db.action.count({ where: { workspaceId: "route-workspace" } })).toBe(3);

    fixture.context.mockResolvedValue({ user: { id: "route-owner" }, workspace: { id: "route-workspace" } });
    const alreadyResolved = await fixture.db.action.findUniqueOrThrow({ where: { id: pendingId } });
    const staleClear = await triageRequest(pendingId, { state: "dismissed", onlyIfOpen: true });
    expect(staleClear.status).toBe(200);
    expect((await staleClear.json()).action.triageState).toBe("resolved");
    expect(await fixture.db.action.findUniqueOrThrow({ where: { id: pendingId } })).toEqual(alreadyResolved);
  });

  it("returns attention, triageState, and open items from REST and MCP timeline reads", async () => {
    const key = await createKey();
    await postAction(actionRequest("POST", key.key, { ...report, status: "pending", attention: "needs_you", externalId: "open-pending" }));
    await postAction(actionRequest("POST", key.key, { ...report, status: "failed", externalId: "open-failed", summary: "Failed send" }));
    await postAction(actionRequest("POST", key.key, { ...report, status: "completed", externalId: "done-item" }));
    const pendingId = (await fixture.db.action.findFirstOrThrow({ where: { externalId: "open-pending" } })).id;
    fixture.context.mockResolvedValue({ user: { id: "route-owner" }, workspace: { id: "route-workspace" } });
    expect((await triageRequest(pendingId, { state: "dismissed" })).status).toBe(200);

    const open = await (await getActions(actionRequest("GET", key.key, undefined, "?open=true"))).json();
    expect(open.actions.map((row: { externalId: string }) => row.externalId)).toEqual(["open-failed"]);
    expect(open.actions[0]).toMatchObject({ attention: null, triageState: null, status: "failed" });
    const all = await (await getActions(actionRequest("GET", key.key))).json();
    expect(all.actions.find((row: { id: string }) => row.id === pendingId)).toMatchObject({ attention: "needs_you", triageState: "dismissed" });
    expect((await readTimeline({ open: true, limit: 25 }, "route-workspace")).actions.map(row => row.status)).toEqual(["failed"]);
    expect((await readTimeline({ limit: 25 }, "route-workspace")).actions.some(row => row.triageState === "dismissed")).toBe(true);
  });

  it("requires same-origin membership to triage, hides foreign actions, and supports undo", async () => {
    const key = await createKey();
    const created = await postAction(actionRequest("POST", key.key, { ...report, status: "failed", externalId: "triage-failed" }));
    const id = (await created.json()).id;
    fixture.canRead.mockImplementation((workspaceId: string) => workspaceId === "route-workspace");
    fixture.context.mockResolvedValue({ user: { id: "route-owner" }, workspace: { id: "route-workspace" } });

    expect((await triageRequest(id, { state: "resolved" }, "route-workspace", { Origin: "https://other.example.test" })).status).toBe(403);
    fixture.context.mockResolvedValueOnce(null);
    expect((await triageRequest(id, { state: "resolved" })).status).toBe(403);
    expect((await triageRequest(id, { state: "resolved" }, "foreign-workspace")).status).toBe(403);

    const foreign = await createKey("foreign-workspace", "route-outsider");
    const foreignAction = await postAction(actionRequest("POST", foreign.key, { ...report, status: "pending", externalId: "foreign-pending" }));
    const foreignId = (await foreignAction.json()).id;
    fixture.context.mockResolvedValue({ user: { id: "route-owner" }, workspace: { id: "route-workspace" } });
    expect((await triageRequest(foreignId, { state: "resolved" })).status).toBe(404);

    expect((await triageRequest(id, { state: "resolved" })).status).toBe(200);
    expect(await fixture.db.action.findUniqueOrThrow({ where: { id } })).toMatchObject({ triageState: "resolved", triagedById: "route-owner" });
    const openFeed = await (await getFeed(new Request(`${origin}/api/feed?workspaceId=route-workspace&status=attention`))).json();
    expect(openFeed.actions.map((row: { id: string }) => row.id)).not.toContain(id);

    expect((await triageRequest(id, { state: null })).status).toBe(200);
    expect(await fixture.db.action.findUniqueOrThrow({ where: { id } })).toMatchObject({ triageState: null, triagedAt: null, triagedById: null });
  });

  it("groups the brief API response and excludes recently triaged reports", async () => {
    const key = await createKey();
    const now = new Date().toISOString();
    await postAction(actionRequest("POST", key.key, {
      ...report, status: "pending", attention: "needs_you", externalId: "brief-needs", summary: "Need a decision", occurredAt: now,
    }));
    await postAction(actionRequest("POST", key.key, {
      ...report, status: "failed", externalId: "brief-failed", summary: "Send failed", occurredAt: now,
    }));
    await postAction(actionRequest("POST", key.key, {
      ...report, status: "pending", externalId: "brief-wait", summary: "Waiting on Stripe", occurredAt: now,
    }));
    await postAction(actionRequest("POST", key.key, {
      ...report, status: "completed", externalId: "brief-done", summary: "Sent it", value: 12.5, currency: "USD", occurredAt: now,
    }));
    fixture.context.mockResolvedValue({ user: { id: "route-owner" }, workspace: { id: "route-workspace" } });
    const requestBrief = () => getFeed(new Request(`${origin}/api/feed?workspaceId=route-workspace&view=brief&timeZone=UTC`));
    const response = await requestBrief();
    expect(response.status).toBe(200);
    const brief = await response.json();
    expect(brief.needsYou.map((item: { summary: string }) => item.summary)).toEqual(["Need a decision"]);
    expect(brief.failed.map((item: { summary: string }) => item.summary)).toEqual(["Send failed"]);
    expect(brief.waiting.map((item: { summary: string }) => item.summary)).toEqual(["Waiting on Stripe"]);
    expect(brief.doneCount).toBe(1);
    expect(brief.reportedAmounts[0]).toMatchObject({ currency: "USD", total: 12.5 });

    expect((await triageRequest(brief.needsYou[0].id, { state: "dismissed", onlyIfOpen: true })).status).toBe(200);
    expect((await triageRequest(brief.failed[0].id, { state: "resolved" })).status).toBe(200);
    expect(await (await requestBrief()).json()).toMatchObject({
      needsYou: [], failed: [], waiting: brief.waiting, done: brief.done, doneCount: 1, reportedAmounts: brief.reportedAmounts,
    });
  });
});
