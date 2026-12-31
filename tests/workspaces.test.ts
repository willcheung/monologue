import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaLibSQL } from "@prisma/adapter-libsql";

const fixture = vi.hoisted(() => ({ db: undefined as unknown as PrismaClient }));
vi.mock("@/lib/db", () => ({ get db() { return fixture.db; } }));
vi.mock("server-only", () => ({}));
import { getWorkspaceInvitationInfo } from "@/lib/workspace-invitation-info";
import { getAccessibleAgentWorkspaceId, getAgentProfile, listAgentSummaries, listMyAgentSummaries, listRecapAgents } from "@/lib/agents";
import { acceptWorkspaceInvitation, createSharedWorkspace, ensurePersonalWorkspace, hashInvitation, inviteWorkspaceMember, listWorkspaces, removeWorkspaceMember } from "@/lib/workspace-service";
import { credentialMembershipValid, workspaceAccess } from "@/lib/workspace-access";
import { authenticateApiRequest, createWorkspaceAgentApiKey, DEFAULT_AGENT_SCOPES } from "@/lib/api-keys";
import { approveAgentConnection, claimAgentConnection, createAgentConnection } from "@/lib/agent-connections";
import { createAction } from "@/lib/actions";
import { dailyWorkspaceReport, saveReportSettings } from "@/lib/workspace-reports";
import { isWorkspaceDev } from "@/lib/runtime";
import { requireSameOrigin } from "@/lib/workspace-http";
import { listBriefingConnections } from "@/lib/briefing-connections";
import { mcpResource } from "@/lib/mcp-oauth";
import { getWorkspaceActivity } from "@/lib/workspace-activity";
import { migrateFixture } from "./helpers/migrate-fixture";

let directory: string;
beforeAll(async () => {
  vi.stubEnv("MONOLOGUE_MODE", "cloud");
  directory = mkdtempSync(path.join(tmpdir(), "monologue-workspace-test-"));
  const url = `file:${path.join(directory, "test.db")}`;
  await migrateFixture(url, async (client, name) => {
    if (name === "20261004000000_workspaces") {
      await client.execute('INSERT INTO "user" (id,name,email,emailVerified,updatedAt) VALUES (\'legacy-owner\',\'Legacy\',\'legacy@example.test\',1,CURRENT_TIMESTAMP)');
      await client.execute('INSERT INTO "Workspace" (id,name,ownerId,updatedAt) VALUES (\'legacy-workspace\',\'Existing feed\',\'legacy-owner\',CURRENT_TIMESTAMP)');
    }
  });
  fixture.db = process.env.MCP_TEST_LIBSQL === "1" ? new PrismaClient({ adapter: new PrismaLibSQL({ url }) }) : new PrismaClient({ datasourceUrl: url });
  for (const id of ["owner", "member", "third", "outsider", "unverified"]) await fixture.db.user.create({ data: { id, name: id, email: `${id}@example.test`, emailVerified: id !== "unverified" } });
});
afterAll(async () => {
  try { await fixture.db?.$disconnect(); }
  finally {
    try { if (directory) rmSync(directory, { recursive: true, force: true }); }
    finally { vi.unstubAllEnvs(); }
  }
});
const report = { source: "self_reported" as const, agentName: "Codex", verb: "Sent", summary: "Fixture: sent a customer message", category: "communication" as const, status: "completed" as const, system: "Email", externalId: "same-action-id" };
const bearer = (key: string) => new Request("http://localhost/api/actions", { headers: { Authorization: `Bearer ${key}` } });
const settings = { emailEnabled: true, slackEnabled: true, slackChannel: "#updates", hour: 9, timeZone: "America/Los_Angeles" };

describe("shared workspaces", () => {
  it("keeps profile totals, time bounds and a limited receipt preview in the selected workspace", async () => {
    const owner = await fixture.db.user.create({ data: { id: "profile-owner", name: "Profile owner", email: "profile@example.test", emailVerified: true } });
    const workspace = await createSharedWorkspace(owner.id, "Profile scope");
    const agent = await fixture.db.agent.create({ data: {
      workspaceId: workspace.id, name: "Worker", displayName: "Scout", connectedByUserId: owner.id,
    } });
    const other = await ensurePersonalWorkspace(owner.id);
    expect(await getAgentProfile(other.id, agent.id)).toBeNull();
    expect(await getAgentProfile(workspace.id, agent.id)).toMatchObject({
      firstSeen: agent.createdAt, totalActions: 0, lastActive: null, recentActions: [],
    });
    const rows = Array.from({ length: 14 }, (_, index) => ({
      ...report, workspaceId: workspace.id, agentId: agent.id, externalId: null, reportedByUserId: owner.id,
      occurredAt: new Date(Date.UTC(2025, 1, index + 1)), metadata: { before: "a", after: "b", extra: "detail only" },
    }));
    await fixture.db.action.createMany({ data: rows });
    const profile = await getAgentProfile(workspace.id, agent.id);
    expect(profile).toMatchObject({ totalActions: 14, firstSeen: rows[0].occurredAt, lastActive: rows[13].occurredAt });
    expect(profile?.recentActions).toHaveLength(12);
    expect(profile?.recentActions[0]).toMatchObject({ agentName: "Scout", reportedByUser: { name: owner.name } });
    expect(profile?.recentActions[0].metadata).toEqual({ before: "a", after: "b" });
    expect(await listRecapAgents(workspace.id)).toEqual([{ id: agent.id, name: "Scout", connectedByName: owner.name, locked: false }]);
  });

  it("reads profile dates from reports written as SQLite millisecond timestamps", async () => {
    const workspace = await createSharedWorkspace("third", "Imported history");
    const agent = await fixture.db.agent.create({ data: { workspaceId: workspace.id, name: "Imported agent" } });
    const first = new Date("2025-04-25T04:30:00.123Z");
    const last = new Date("2025-04-27T11:05:00.456Z");
    // Native Prisma writes integer dates. Exercise the hosted reader against that same storage format.
    const writer = new PrismaClient({ datasourceUrl: `file:${path.join(directory, "test.db")}` });
    try {
      await writer.action.createMany({ data: [last, first].map((occurredAt, index) => ({
        ...report, workspaceId: workspace.id, agentId: agent.id, externalId: null, system: `App ${index}`, occurredAt,
      })) });
    } finally {
      await writer.$disconnect();
    }
    const profile = await getAgentProfile(workspace.id, agent.id);
    expect(profile).toMatchObject({ firstSeen: first, lastActive: last, totalActions: 2 });
    expect(profile?.recentActions.map(action => action.occurredAt)).toEqual([last, first]);
  });

  it("aggregates only the requested workspace, across bounded batches, without private action content", async () => {
    await fixture.db.user.create({ data: { id: "activity-owner", name: "Fixture", email: "activity-owner@example.test", emailVerified: true } });
    const workspace = await createSharedWorkspace("activity-owner", "Activity test");
    const personal = await ensurePersonalWorkspace("activity-owner");
    const now = new Date("2026-10-14T12:00:00Z");
    for (const id of ["matrix-agent-a", "matrix-agent-b"]) await fixture.db.agent.create({ data: { id, workspaceId: workspace.id, name: "Same name" } });
    // Cross the batch boundary to detect skipped or double-counted persisted rows.
    await fixture.db.action.createMany({ data: Array.from({ length: 503 }, (_, i) => ({
      workspaceId: workspace.id, agentId: i % 2 ? "matrix-agent-a" : "matrix-agent-b", agentName: "Same name",
      verb: "Sent", summary: "PRIVATE CUSTOMER CONTENT", metadata: { secret: "PRIVATE METADATA" },
      category: "communication", system: "Email", status: "completed", occurredAt: new Date("2026-10-13T12:00:00Z"),
    })) });
    for (const [workspaceId, status, occurredAt] of [[personal.id, "completed", now], [workspace.id, "pending", now], [workspace.id, "failed", now], [workspace.id, "completed", new Date("2026-10-14T12:00:00.001Z")], [workspace.id, "completed", new Date("2026-09-16T23:59:59Z")]] as const) {
      await fixture.db.action.create({ data: { workspaceId, status, occurredAt, agentName: "Excluded", verb: "Sent", summary: "Excluded", category: "communication", system: "Email" } });
    }
    const result = await getWorkspaceActivity(workspace.id, now, "UTC");
    expect(result).toMatchObject({ totalActions: 503, activeAgents: 2, activeDays: 1 });
    expect(result).not.toHaveProperty("agents");
    expect(result).not.toHaveProperty("apps");
    expect(result).not.toHaveProperty("categories");
    expect(JSON.stringify(result)).not.toMatch(/PRIVATE|matrix-agent|workspaceId|reportedBy|metadata|summary/);
    expect((await getWorkspaceActivity(personal.id, now)).totalActions).toBe(1);
    expect(await workspaceAccess(fixture.db, workspace.id, "outsider")).toBeNull();
  });
  it("continues a workspace streak beyond the matrix window and breaks on a full missing day", async () => {
    await fixture.db.user.create({ data: { id: "streak-owner", name: "Streak fixture", email: "streak@example.test", emailVerified: true } });
    const workspace = await createSharedWorkspace("streak-owner", "Long streak");
    const other = await createSharedWorkspace("streak-owner", "Other streak");
    const now = new Date("2026-10-14T12:00:00Z");
    const days = Array.from({ length: 40 }, (_, index) => new Date(now.getTime() - index * 86400000));
    const record = { agentName: "Fixture", verb: "Updated", summary: "Private calendar", category: "calendar", system: "Calendar", status: "completed" };
    await fixture.db.action.createMany({ data: days.flatMap(occurredAt => Array.from({ length: 15 }, () => ({ ...record, workspaceId: workspace.id, occurredAt }))) });
    expect(await getWorkspaceActivity(workspace.id, now)).toMatchObject({ currentStreak: 40, totalActions: 420, activeDays: 28 });
    await fixture.db.action.deleteMany({ where: { workspaceId: workspace.id, occurredAt: now } });
    expect(await getWorkspaceActivity(workspace.id, now)).toMatchObject({ currentStreak: 39, totalActions: 405 });
    await fixture.db.action.deleteMany({ where: { workspaceId: workspace.id, occurredAt: days[1] } });
    await fixture.db.action.create({ data: { ...record, workspaceId: other.id, occurredAt: days[1] } });
    await fixture.db.action.create({ data: { ...record, workspaceId: workspace.id, occurredAt: days[1], status: "pending" } });
    expect(await getWorkspaceActivity(workspace.id, now)).toMatchObject({ currentStreak: 0, totalActions: 390 });
  });
  it("backfills existing personal ownership without moving its feed", async () => {
    const workspace = await ensurePersonalWorkspace("legacy-owner");
    expect(workspace).toMatchObject({ id: "legacy-workspace", name: "Existing feed", kind: "personal", personalOwnerId: "legacy-owner" });
    expect(await fixture.db.workspaceMember.findFirst({ where: { workspaceId: workspace.id, userId: "legacy-owner" } })).toMatchObject({ role: "owner" });
  });
  it("allows multiple shared workspaces while preserving one personal workspace", async () => {
    const personal = await ensurePersonalWorkspace("owner");
    expect((await ensurePersonalWorkspace("owner")).id).toBe(personal.id);
    await createSharedWorkspace("owner", "First team"); await createSharedWorkspace("owner", "Second team");
    expect((await listWorkspaces("owner")).filter(workspace => workspace.kind === "shared")).toHaveLength(2);
    expect(await workspaceAccess(fixture.db, personal.id, "member")).toBeNull();
  });
  it("reveals only the validated invitation welcome and rejects stale or unrelated tokens", async () => {
    const workspace = await createSharedWorkspace("owner", "Welcome test");
    const { invitation, token } = await inviteWorkspaceMember(workspace.id, "owner", "member@example.test");
    expect(await getWorkspaceInvitationInfo(token)).toMatchObject({ email: "member@example.test", invitedByUser: { name: "owner" }, workspace: { id: workspace.id, name: "Welcome test" } });
    expect(await getWorkspaceInvitationInfo("a".repeat(43))).toBeNull();
    await fixture.db.workspaceInvitation.update({ where: { id: invitation.id }, data: { cancelledAt: new Date() } });
    expect(await getWorkspaceInvitationInfo(token)).toBeNull();
    await fixture.db.workspaceInvitation.update({ where: { id: invitation.id }, data: { cancelledAt: null, expiresAt: new Date(0) } });
    expect(await getWorkspaceInvitationInfo(token)).toBeNull();
  });
  it("reserves three free seats including the owner and pending invitations", async () => {
    const workspace = await createSharedWorkspace("owner", "Seat test");
    await inviteWorkspaceMember(workspace.id, "owner", "member@example.test");
    await inviteWorkspaceMember(workspace.id, "owner", "third@example.test");
    await expect(inviteWorkspaceMember(workspace.id, "owner", "outsider@example.test")).rejects.toThrow("reserved all 3 seats");
    expect(await fixture.db.workspaceMember.count({ where: { workspaceId: workspace.id } })).toBe(1);
  });
  it.each(["plus", "unexpected-plan"])("caps invite creation and joining at three even with stored plan %s", async plan => {
    const workspace = await createSharedWorkspace("owner", `Plan cap ${plan}`);
    await fixture.db.workspace.update({ where: { id: workspace.id }, data: { plan } });
    const member = await inviteWorkspaceMember(workspace.id, "owner", "member@example.test");
    const third = await inviteWorkspaceMember(workspace.id, "owner", "third@example.test");
    await expect(inviteWorkspaceMember(workspace.id, "owner", "outsider@example.test")).rejects.toThrow("reserved all 3 seats");
    await acceptWorkspaceInvitation("member", "member@example.test", member.token);
    await acceptWorkspaceInvitation("third", "third@example.test", third.token);
    const oldToken = `previously-issued:${workspace.id}`;
    await fixture.db.workspaceInvitation.create({ data: { workspaceId: workspace.id, email: "outsider@example.test", invitedByUserId: "owner", tokenHash: hashInvitation(oldToken), expiresAt: new Date(Date.now() + 86400000) } });
    await expect(acceptWorkspaceInvitation("outsider", "outsider@example.test", oldToken)).rejects.toThrow("3-person limit");
    expect(await fixture.db.workspaceMember.count({ where: { workspaceId: workspace.id } })).toBe(3);
  });
  it("releases places after an invitation is cancelled or expired and a member is removed", async () => {
    const workspace = await createSharedWorkspace("owner", "Released places");
    const member = await inviteWorkspaceMember(workspace.id, "owner", "member@example.test");
    const third = await inviteWorkspaceMember(workspace.id, "owner", "third@example.test");
    await fixture.db.workspaceInvitation.update({ where: { id: third.invitation.id }, data: { cancelledAt: new Date() } });
    const outsider = await inviteWorkspaceMember(workspace.id, "owner", "outsider@example.test");
    await fixture.db.workspaceInvitation.update({ where: { id: outsider.invitation.id }, data: { expiresAt: new Date(0) } });
    const replacement = await inviteWorkspaceMember(workspace.id, "owner", "third@example.test");
    await acceptWorkspaceInvitation("member", "member@example.test", member.token);
    await acceptWorkspaceInvitation("third", "third@example.test", replacement.token);
    await expect(inviteWorkspaceMember(workspace.id, "owner", "outsider@example.test")).rejects.toThrow("reserved all 3 seats");
    await removeWorkspaceMember(workspace.id, "owner", "third");
    await inviteWorkspaceMember(workspace.id, "owner", "outsider@example.test");
    expect(await fixture.db.workspaceMember.count({ where: { workspaceId: workspace.id } })).toBe(2);
  });
  it("does not let concurrent acceptance of older invitations exceed three people", async () => {
    const workspace = await createSharedWorkspace("owner", "Concurrent joining");
    await fixture.db.workspaceMember.create({ data: { workspaceId: workspace.id, userId: "member" } });
    const tokens = ["third", "outsider"].map(userId => `${workspace.id}:${userId}`);
    for (const [index, userId] of ["third", "outsider"].entries()) await fixture.db.workspaceInvitation.create({ data: { workspaceId: workspace.id, email: `${userId}@example.test`, invitedByUserId: "owner", tokenHash: hashInvitation(tokens[index]), expiresAt: new Date(Date.now() + 86400000) } });
    const results = await Promise.allSettled([acceptWorkspaceInvitation("third", "third@example.test", tokens[0]), acceptWorkspaceInvitation("outsider", "outsider@example.test", tokens[1])]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(await fixture.db.workspaceMember.count({ where: { workspaceId: workspace.id } })).toBe(3);
  }, 15000);
  it("does not oversubscribe seats during concurrent invitation requests", async () => {
    const workspace = await createSharedWorkspace("owner", "Concurrent seats");
    await inviteWorkspaceMember(workspace.id, "owner", "member@example.test");
    const results = await Promise.allSettled([inviteWorkspaceMember(workspace.id, "owner", "third@example.test"), inviteWorkspaceMember(workspace.id, "owner", "outsider@example.test")]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(await fixture.db.workspaceInvitation.count({ where: { workspaceId: workspace.id } })).toBe(2);
  }, 15000);
  it("binds invitations to a verified email and preserves personal privacy", async () => {
    const workspace = await createSharedWorkspace("owner", "Email-bound team");
    const { invitation, token } = await inviteWorkspaceMember(workspace.id, "owner", "MEMBER@example.test");
    expect(invitation.tokenHash).not.toBe(token);
    await expect(acceptWorkspaceInvitation("outsider", "outsider@example.test", token)).rejects.toThrow("Sign in with the email");
    await acceptWorkspaceInvitation("member", "member@example.test", token);
    expect(await workspaceAccess(fixture.db, workspace.id, "member")).toMatchObject({ role: "member" });
    expect((await listWorkspaces("member")).some(item => item.id === workspace.id)).toBe(true);
    const personal = await ensurePersonalWorkspace("owner");
    expect((await listWorkspaces("member")).some(item => item.id === personal.id)).toBe(false);
    expect(await workspaceAccess(fixture.db, workspace.id, "outsider")).toBeNull();
  });
  it("rejects unverified, cancelled, expired and replayed-after-removal invitations", async () => {
    const workspace = await createSharedWorkspace("owner", "Invite validity");
    const { token } = await inviteWorkspaceMember(workspace.id, "owner", "unverified@example.test");
    await expect(acceptWorkspaceInvitation("unverified", "unverified@example.test", token)).rejects.toThrow("Verify your email");
    const invited = await inviteWorkspaceMember(workspace.id, "owner", "member@example.test");
    await acceptWorkspaceInvitation("member", "member@example.test", invited.token);
    await removeWorkspaceMember(workspace.id, "owner", "member");
    await expect(acceptWorkspaceInvitation("member", "member@example.test", invited.token)).rejects.toThrow("already been used");
    await fixture.db.workspaceInvitation.update({ where: { id: invited.invitation.id }, data: { cancelledAt: new Date() } });
    await expect(acceptWorkspaceInvitation("member", "member@example.test", invited.token)).rejects.toThrow("expired or was cancelled");
    await fixture.db.workspaceInvitation.update({ where: { id: invited.invitation.id }, data: { cancelledAt: null, expiresAt: new Date(0) } });
    await expect(acceptWorkspaceInvitation("member", "member@example.test", invited.token)).rejects.toThrow("expired or was cancelled");
  });
  it("does not let members manage membership or remove the owner", async () => {
    const workspace = await createSharedWorkspace("owner", "Owner management");
    await fixture.db.workspaceMember.create({ data: { workspaceId: workspace.id, userId: "member" } });
    await expect(inviteWorkspaceMember(workspace.id, "member", "third@example.test")).rejects.toThrow("don't have access");
    await expect(removeWorkspaceMember(workspace.id, "member", "owner")).rejects.toThrow("don't have access");
    await expect(removeWorkspaceMember(workspace.id, "owner", "owner")).rejects.toThrow("owner cannot be removed");
  });
  it("keeps same-named assistants and retry deduplication separate by person", async () => {
    const workspace = await createSharedWorkspace("owner", "Identity test");
    await fixture.db.workspaceMember.create({ data: { workspaceId: workspace.id, userId: "member" } });
    const ownerKey = await createWorkspaceAgentApiKey(workspace.id, "Codex", "owner");
    const memberKey = await createWorkspaceAgentApiKey(workspace.id, "Codex", "member");
    const a = (await authenticateApiRequest(bearer(ownerKey.key)))!;
    const b = (await authenticateApiRequest(bearer(memberKey.key)))!;
    expect(a.agentId).not.toBe(b.agentId);
    const first = await createAction({ ...report, agentId: a.agentId! }, workspace.id, a.keyId);
    const second = await createAction({ ...report, agentId: b.agentId! }, workspace.id, b.keyId);
    expect(second.action.id).not.toBe(first.action.id);
    expect(first.action.reportedByUserId).toBe("owner"); expect(second.action.reportedByUserId).toBe("member");
    expect((await createAction({ ...report, agentId: a.agentId! }, workspace.id, a.keyId)).duplicate).toBe(true);
    expect((await authenticateApiRequest(bearer(memberKey.key)))!.workspaceId).toBe(workspace.id);
  });
  it("reuses a previously registered agent on reconnect and keeps workspace isolation", async () => {
    const workspace = await createSharedWorkspace("owner", "Reconnect identity");
    const first = await createWorkspaceAgentApiKey(workspace.id, "Monologue CEO", "owner");
    const firstCredential = (await authenticateApiRequest(bearer(first.key)))!;
    const reported = await createAction({ ...report, agentId: firstCredential.agentId!, externalId: "reconnect-history" }, workspace.id, firstCredential.keyId);
    const again = await createWorkspaceAgentApiKey(workspace.id, "  monologue ceo ", "owner");
    const againCredential = (await authenticateApiRequest(bearer(again.key)))!;
    expect(againCredential.agentId).toBe(firstCredential.agentId);
    expect(await fixture.db.action.findUnique({ where: { id: reported.action.id } })).toMatchObject({ agentId: firstCredential.agentId });
    expect(await fixture.db.agent.count({ where: { workspaceId: workspace.id, connectedByUserId: "owner", deletedAt: null } })).toBe(1);

    const pending = await createAgentConnection({ agentName: "Monologue CEO", platform: "Codex", skillVersion: "1.2.12" });
    await approveAgentConnection(pending.connection.id, pending.approvalCode, workspace.id, "owner", DEFAULT_AGENT_SCOPES);
    const claim = await claimAgentConnection(pending.connection.id, pending.deviceCode);
    expect(claim.status).toBe("connected");
    if (claim.status !== "connected") throw new Error("Expected an approved connection");
    expect((await authenticateApiRequest(bearer(claim.key)))!.agentId).toBe(firstCredential.agentId);

    const created = await createWorkspaceAgentApiKey(workspace.id, "Research Desk", "owner");
    expect((await authenticateApiRequest(bearer(created.key)))!.agentId).not.toBe(firstCredential.agentId);

    const foreignWorkspace = await createSharedWorkspace("member", "Foreign reconnect identity");
    const foreign = await createWorkspaceAgentApiKey(foreignWorkspace.id, "Monologue CEO", "member");
    expect((await authenticateApiRequest(bearer(foreign.key)))!.agentId).not.toBe(firstCredential.agentId);

    const concurrent = await Promise.all([
      createWorkspaceAgentApiKey(workspace.id, "Concurrent Desk", "owner"),
      createWorkspaceAgentApiKey(workspace.id, "concurrent desk", "owner"),
    ]);
    const concurrentIds = await Promise.all(concurrent.map(async key => (await authenticateApiRequest(bearer(key.key)))!.agentId));
    expect(new Set(concurrentIds).size).toBe(1);
  });
  it("keeps platform mismatches separate and does not revive deleted agents", async () => {
    const workspace = await createSharedWorkspace("owner", "Platform identity");
    const codex = await createAgentConnection({ agentName: "Assistant", platform: "Codex", skillVersion: "1.2.12" });
    await approveAgentConnection(codex.connection.id, codex.approvalCode, workspace.id, "owner", DEFAULT_AGENT_SCOPES);
    const codexClaim = await claimAgentConnection(codex.connection.id, codex.deviceCode);
    if (codexClaim.status !== "connected") throw new Error("Expected an approved connection");
    const codexAgentId = (await authenticateApiRequest(bearer(codexClaim.key)))!.agentId!;

    const claude = await createAgentConnection({ agentName: "Assistant", platform: "Claude Code", skillVersion: "1.2.12" });
    await approveAgentConnection(claude.connection.id, claude.approvalCode, workspace.id, "owner", DEFAULT_AGENT_SCOPES);
    const claudeClaim = await claimAgentConnection(claude.connection.id, claude.deviceCode);
    if (claudeClaim.status !== "connected") throw new Error("Expected an approved connection");
    expect((await authenticateApiRequest(bearer(claudeClaim.key)))!.agentId).not.toBe(codexAgentId);

    const unnamed = await createAgentConnection({ agentName: "Assistant" });
    await approveAgentConnection(unnamed.connection.id, unnamed.approvalCode, workspace.id, "owner", DEFAULT_AGENT_SCOPES);
    const unnamedClaim = await claimAgentConnection(unnamed.connection.id, unnamed.deviceCode);
    if (unnamedClaim.status !== "connected") throw new Error("Expected an approved connection");
    const unnamedAgentId = (await authenticateApiRequest(bearer(unnamedClaim.key)))!.agentId!;
    expect(unnamedAgentId).not.toBe(codexAgentId);
    expect(await fixture.db.agent.findUniqueOrThrow({ where: { id: unnamedAgentId } })).toMatchObject({ platform: null, name: "Assistant" });

    const unnamedAgain = await createAgentConnection({ agentName: "assistant" });
    await approveAgentConnection(unnamedAgain.connection.id, unnamedAgain.approvalCode, workspace.id, "owner", DEFAULT_AGENT_SCOPES);
    const unnamedAgainClaim = await claimAgentConnection(unnamedAgain.connection.id, unnamedAgain.deviceCode);
    if (unnamedAgainClaim.status !== "connected") throw new Error("Expected an approved connection");
    expect((await authenticateApiRequest(bearer(unnamedAgainClaim.key)))!.agentId).toBe(unnamedAgentId);

    const live = await createWorkspaceAgentApiKey(workspace.id, "Deleted helper", "owner");
    const liveAgentId = (await authenticateApiRequest(bearer(live.key)))!.agentId!;
    await fixture.db.agent.update({ where: { id: liveAgentId }, data: { deletedAt: new Date() } });
    const revived = await createWorkspaceAgentApiKey(workspace.id, "Deleted helper", "owner");
    const revivedAgentId = (await authenticateApiRequest(bearer(revived.key)))!.agentId!;
    expect(revivedAgentId).not.toBe(liveAgentId);
    expect(await fixture.db.agent.findUniqueOrThrow({ where: { id: liveAgentId } })).toMatchObject({ deletedAt: expect.any(Date) });
  });
  it("revokes removed members' keys and pending claims without deleting history", async () => {
    const workspace = await createSharedWorkspace("owner", "Removal test");
    await fixture.db.workspaceMember.create({ data: { workspaceId: workspace.id, userId: "member" } });
    const key = await createWorkspaceAgentApiKey(workspace.id, "Codex", "member");
    const credential = (await authenticateApiRequest(bearer(key.key)))!;
    const action = await createAction({ ...report, agentId: credential.agentId! }, workspace.id, credential.keyId);
    const pending = await createAgentConnection({ agentName: "Codex", platform: "Codex", skillVersion: "1.2.12" });
    await approveAgentConnection(pending.connection.id, pending.approvalCode, workspace.id, "member");
    await removeWorkspaceMember(workspace.id, "owner", "member");
    expect(await authenticateApiRequest(bearer(key.key))).toBeNull();
    expect(await credentialMembershipValid(fixture.db, { workspaceId: workspace.id, createdByUserId: "member" })).toBe(false);
    expect((await claimAgentConnection(pending.connection.id, pending.deviceCode)).status).not.toBe("connected");
    expect(await fixture.db.action.findUnique({ where: { id: action.action.id } })).toMatchObject({ reportedByUserId: "member" });
    expect(await workspaceAccess(fixture.db, workspace.id, "member")).toBeNull();
  });
  it("preserves reporting-only approval from an older browser form even if re-approved", async () => {
    const workspace = await createSharedWorkspace("owner", "Older consent");
    const pending = await createAgentConnection({ agentName: "Older client" });
    await approveAgentConnection(pending.connection.id, pending.approvalCode, workspace.id, "owner");
    await approveAgentConnection(pending.connection.id, pending.approvalCode, workspace.id, "owner", DEFAULT_AGENT_SCOPES);
    const claim = await claimAgentConnection(pending.connection.id, pending.deviceCode);
    if (claim.status !== "connected") throw new Error("Expected an approved connection");
    expect(await authenticateApiRequest(bearer(claim.key))).toMatchObject({ workspaceId: workspace.id, scopes: "actions:write" });
  });
  it("lets members connect their own agents but rejects outsiders", async () => {
    const workspace = await createSharedWorkspace("owner", "Member connection");
    await fixture.db.workspaceMember.create({ data: { workspaceId: workspace.id, userId: "member" } });
    const pending = await createAgentConnection({ agentName: "Codex", platform: "Codex", skillVersion: "1.2.12" });
    await expect(approveAgentConnection(pending.connection.id, pending.approvalCode, workspace.id, "outsider")).rejects.toThrow("don't have access");
    await approveAgentConnection(pending.connection.id, pending.approvalCode, workspace.id, "member", DEFAULT_AGENT_SCOPES);
    const claim = await claimAgentConnection(pending.connection.id, pending.deviceCode);
    expect(claim.status).toBe("connected");
    if (claim.status !== "connected") throw new Error("Expected an approved connection");
    expect(await authenticateApiRequest(bearer(claim.key))).toMatchObject({ workspaceId: workspace.id, createdByUserId: "member", scopes: DEFAULT_AGENT_SCOPES });
    await removeWorkspaceMember(workspace.id, "owner", "member");
    expect(await authenticateApiRequest(bearer(claim.key))).toBeNull();
  });
  it("lets every workspace owner save morning email settings and rejects members", async () => {
    const personal = await ensurePersonalWorkspace("owner");
    expect(await saveReportSettings(personal.id, "owner", settings)).toMatchObject(settings);
    const workspace = await createSharedWorkspace("owner", "Shared report settings");
    await fixture.db.workspaceMember.create({ data: { workspaceId: workspace.id, userId: "member" } });
    await expect(saveReportSettings(workspace.id, "member", settings)).rejects.toThrow("don't have access");
    await expect(saveReportSettings(workspace.id, "owner", { ...settings, timeZone: "invalid-timezone" })).rejects.toThrow("valid time");
    expect(await saveReportSettings(workspace.id, "owner", settings)).toMatchObject(settings);
  });
  it("enables the morning email by default for new workspaces and keeps existing opt-outs", async () => {
    await fixture.db.user.create({ data: { id: "new-email-owner", name: "New owner", email: "new-email@example.test", emailVerified: true } });
    const personal = await ensurePersonalWorkspace("new-email-owner");
    expect(await fixture.db.workspaceReportSettings.findUnique({ where: { workspaceId: personal.id } })).toMatchObject({
      emailEnabled: true, slackEnabled: false, hour: 9, timeZone: "America/New_York", lastSentAt: null,
    });
    const shared = await createSharedWorkspace("new-email-owner", "Default email team");
    expect(await fixture.db.workspaceReportSettings.findUnique({ where: { workspaceId: shared.id } })).toMatchObject({
      emailEnabled: true, hour: 9, timeZone: "America/New_York",
    });

    const existing = await ensurePersonalWorkspace("legacy-owner");
    expect(existing.id).toBe("legacy-workspace");
    expect(await fixture.db.workspaceReportSettings.findUnique({ where: { workspaceId: existing.id } })).toBeNull();

    expect(await saveReportSettings(personal.id, "new-email-owner", {
      emailEnabled: false, slackEnabled: false, slackChannel: null, hour: 9, timeZone: "America/Los_Angeles",
    })).toMatchObject({ emailEnabled: false });
    expect((await ensurePersonalWorkspace("new-email-owner")).id).toBe(personal.id);
    expect(await fixture.db.workspaceReportSettings.findUnique({ where: { workspaceId: personal.id } })).toMatchObject({
      emailEnabled: false, timeZone: "America/Los_Angeles",
    });
  });
  it("includes only the selected workspace's daily activity and original person", async () => {
    const workspace = await createSharedWorkspace("owner", "Report isolation");
    const key = await createWorkspaceAgentApiKey(workspace.id, "Codex", "owner");
    const credential = (await authenticateApiRequest(bearer(key.key)))!;
    const action = await createAction({ ...report, agentId: credential.agentId! }, workspace.id, key.id);
    const reportResult = await dailyWorkspaceReport(workspace.id, new Date(Date.now()+1000));
    expect(reportResult.actions.map(row => row.id)).toEqual([action.action.id]);
    expect(reportResult.actions[0].reportedByUser?.name).toBe("owner");
    expect(reportResult.people).toBe(1);
  });
  it("lists a person's agents across accessible workspaces without including teammates or other accounts", async () => {
    const personal = await ensurePersonalWorkspace("member");
    const shared = await createSharedWorkspace("owner", "Cross-workspace agents");
    await fixture.db.workspaceMember.create({ data: { workspaceId: shared.id, userId: "member" } });
    const ownPersonalKey = await createWorkspaceAgentApiKey(personal.id, "Personal helper", "member");
    const ownSharedKey = await createWorkspaceAgentApiKey(shared.id, "Team helper", "member");
    const teammateKey = await createWorkspaceAgentApiKey(shared.id, "Teammate helper", "owner");
    const ownPersonal = (await authenticateApiRequest(bearer(ownPersonalKey.key)))!;
    const ownShared = (await authenticateApiRequest(bearer(ownSharedKey.key)))!;
    const teammate = (await authenticateApiRequest(bearer(teammateKey.key)))!;
    await createAction({ ...report, agentId: ownPersonal.agentId!, system: "Calendar" }, personal.id, ownPersonal.keyId);
    await createAction({ ...report, agentId: ownShared.agentId!, system: "Email" }, shared.id, ownShared.keyId);
    await createAction({ ...report, agentId: teammate.agentId!, system: "Teammate-only system" }, shared.id, teammate.keyId);
    const legacy = await fixture.db.agent.create({ data: { workspaceId: personal.id, name: "Legacy personal helper" } });
    const outside = await createSharedWorkspace("outsider", "Inaccessible former team");
    const former = await fixture.db.agent.create({ data: { workspaceId: outside.id, name: "Former helper", connectedByUserId: "member" } });
    const sharedRoster = await listAgentSummaries(shared.id);
    expect(sharedRoster.map(row => row.id).sort()).toEqual([ownShared.agentId!, teammate.agentId!].sort());
    expect(sharedRoster.every(row => row.workspaceId === shared.id)).toBe(true);
    expect(sharedRoster.find(row => row.id === teammate.agentId)?.connectedByName).toBe("owner");
    const personalRoster = await listAgentSummaries(personal.id);
    expect(personalRoster.map(row => row.id).sort()).toEqual([ownPersonal.agentId!, legacy.id].sort());
    const rows = await listMyAgentSummaries("member");
    expect(rows.find(row => row.id === ownPersonal.agentId)).toMatchObject({ workspaceId: personal.id, actionCount: 1, systems: ["Calendar"] });
    expect(rows.find(row => row.id === ownShared.agentId)).toMatchObject({ workspaceId: shared.id, actionCount: 1, systems: ["Email"] });
    expect(rows.some(row => row.id === legacy.id)).toBe(true);
    expect(rows.some(row => row.id === teammate.agentId || row.id === former.id)).toBe(false);
    expect(await getAccessibleAgentWorkspaceId("member", ownPersonal.agentId!)).toBe(personal.id);
    expect(await getAccessibleAgentWorkspaceId("owner", ownPersonal.agentId!)).toBeNull();
    expect(await getAccessibleAgentWorkspaceId("member", former.id)).toBeNull();
  });
  it("removes a former workspace from account-wide agent listings and direct profile resolution", async () => {
    const shared = await createSharedWorkspace("owner", "Account listing removal");
    await fixture.db.workspaceMember.create({ data: { workspaceId: shared.id, userId: "member" } });
    const key = await createWorkspaceAgentApiKey(shared.id, "Removed member helper", "member");
    const credential = (await authenticateApiRequest(bearer(key.key)))!;
    expect((await listMyAgentSummaries("member")).some(row => row.id === credential.agentId)).toBe(true);
    expect(await getAccessibleAgentWorkspaceId("member", credential.agentId!)).toBe(shared.id);
    await removeWorkspaceMember(shared.id, "owner", "member");
    expect((await listMyAgentSummaries("member")).some(row => row.id === credential.agentId)).toBe(false);
    expect(await getAccessibleAgentWorkspaceId("member", credential.agentId!)).toBeNull();
    expect(await fixture.db.agent.findUnique({ where: { id: credential.agentId! } })).not.toBeNull();
  });
  it("shows only the current person's live MCP read connections for this workspace", async () => {
    const workspace = await createSharedWorkspace("owner", "Briefing access");
    const other = await createSharedWorkspace("owner", "Other briefing workspace");
    await fixture.db.workspaceMember.create({ data: { workspaceId: workspace.id, userId: "member" } });
    const now = new Date();
    await fixture.db.mcpOAuthClient.create({ data: { id: "briefing-client", name: "Fixture client", redirectUris: ["http://localhost/callback"], authMethod: "none" } });
    async function connection(name: string, userId = "owner", workspaceId = workspace.id, options: { scopes?: string; expired?: boolean; revoked?: boolean; rotated?: boolean; rest?: boolean; resource?: string } = {}) {
      const key = await createWorkspaceAgentApiKey(workspaceId, name, userId);
      await fixture.db.apiKey.update({ where: { id: key.id }, data: { prefix: options.rest ? "REST connection" : "OAuth connection", scopes: options.scopes ?? "actions:read", revokedAt: options.revoked ? now : null } });
      await fixture.db.mcpOAuthToken.create({ data: { keyId: key.id, clientId: "briefing-client", accessHash: `fixture-access-${name}`, refreshHash: `fixture-refresh-${name}`, resource: options.resource ?? mcpResource(), expiresAt: new Date(now.getTime() + 60000), refreshExpiresAt: new Date(now.getTime() + (options.expired ? -60000 : 60000)), rotatedAt: options.rotated ? now : null } });
    }
    await connection("Own reader");
    await connection("Teammate reader", "member");
    await connection("Other workspace reader", "owner", other.id);
    await connection("Reporting only", "owner", workspace.id, { scopes: "actions:write" });
    await connection("Revoked reader", "owner", workspace.id, { revoked: true });
    await connection("Expired reader", "owner", workspace.id, { expired: true });
    await connection("Rotated reader", "owner", workspace.id, { rotated: true });
    await connection("REST reader", "owner", workspace.id, { rest: true });
    await connection("Different instance", "owner", workspace.id, { resource: "https://other.example.test/mcp" });
    expect(await listBriefingConnections(workspace.id, "owner", now)).toEqual(["Own reader"]);
    expect(await listBriefingConnections(workspace.id, "member", now)).toEqual(["Teammate reader"]);
    await expect(listBriefingConnections(workspace.id, "outsider", now)).rejects.toThrow("don't have access");
  });
});

describe("development and mutation boundaries", () => {
  it("rejects cross-site mutations", () => {
    expect(() => requireSameOrigin(new Request("http://localhost/api/workspaces", { headers: { Origin: "https://attacker.example" } }))).toThrow("origin");
  });
  it("disables sample-account impersonation outside isolated loopback development", () => {
    vi.stubEnv("MONOLOGUE_WORKSPACE_DEV", "1"); vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3100"); vi.stubEnv("DATABASE_URL", "file:/tmp/dev.db"); vi.stubEnv("TURSO_DATABASE_URL", ""); vi.stubEnv("TURSO_AUTH_TOKEN", ""); vi.stubEnv("VERCEL", "");
    expect(isWorkspaceDev()).toBe(true);
    vi.stubEnv("NODE_ENV", "production"); expect(isWorkspaceDev()).toBe(false);
    vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("TURSO_DATABASE_URL", "libsql://example.test"); expect(isWorkspaceDev()).toBe(false);
    vi.stubEnv("TURSO_DATABASE_URL", ""); vi.stubEnv("BETTER_AUTH_URL", "https://example.test"); expect(isWorkspaceDev()).toBe(false);
    vi.unstubAllEnvs();
  });
});
