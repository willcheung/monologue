import "server-only";
import type { Prisma } from "@prisma/client";
import { pageFeedAccess, workspaceFeedAccess } from "./billing-access";
import { db } from "./db";
import { listWorkspaces } from "./workspace-service";

import { agentDisplayName } from "./agent-names";
import { findDeletedRegisteredAgent, findRegisteredAgent, lockWorkspaceAgentWrites } from "./agent-identity";
import { knownChange, timelineFields } from "./timeline";
import { isCloudMode, LOCAL_WORKSPACE_ID } from "./runtime";
import { requireWorkspaceAccess, WorkspaceError } from "./workspace-access";

export function canRenameAgent(workspace: { id: string; kind: string; personalOwnerId: string | null }, connectedBy: string | null, userId: string | null) {
  if (!isCloudMode()) return workspace.id === LOCAL_WORKSPACE_ID && process.env.MONOLOGUE_DEMO_MODE !== "1";
  return Boolean(userId && (connectedBy === userId || (connectedBy === null && workspace.kind === "personal" && workspace.personalOwnerId === userId)));
}

export function canDeleteAgent(workspace: { id: string; ownerId: string | null }, connectedBy: string | null, userId: string | null) {
  if (!isCloudMode()) return workspace.id === LOCAL_WORKSPACE_ID && process.env.MONOLOGUE_DEMO_MODE !== "1";
  return Boolean(userId && (workspace.ownerId === userId || connectedBy === userId));
}

export async function deleteAgent(workspaceId: string, agentId: string, userId: string | null) {
  await db.$transaction(async tx => {
    if (isCloudMode()) {
      if (!userId) throw new WorkspaceError("Sign in to delete an agent.", 401);
      await requireWorkspaceAccess(tx, workspaceId, userId);
    }
    const agent = await tx.agent.findFirst({
      where: { id: agentId, workspaceId },
      select: {
        name: true, platform: true, connectedByUserId: true, grokBotIdentity: true, feedEligibleAt: true, deletedAt: true,
        workspace: { select: { id: true, ownerId: true } },
      },
    });
    if (!agent) throw new WorkspaceError("Agent not found.", 404);
    if (!canDeleteAgent(agent.workspace, agent.connectedByUserId, userId)) throw new WorkspaceError("You cannot delete this agent.", 403);
    if (agent.deletedAt) return;

    const feed = await workspaceFeedAccess(workspaceId, tx);
    const access = feed.accessFor(agentId, agent.feedEligibleAt !== null) ?? "included";
    const deletedAt = new Date();
    await tx.agent.update({
      where: { id: agentId, workspaceId },
      data: { deletedAt, deletedFeedAccess: access === "included" || access === "paid" ? access : null },
    });
    await tx.apiKey.updateMany({
      where: { workspaceId, agentId, revokedAt: null },
      data: { revokedAt: deletedAt },
    });
    if (!agent.grokBotIdentity && agent.connectedByUserId) {
      await tx.agentConnection.updateMany({
        where: { workspaceId, approvedByUserId: agent.connectedByUserId, agentName: agent.name, platform: agent.platform, status: "approved" },
        data: { status: "revoked" },
      });
    }
  });
}

export async function renameAgent(workspaceId: string, agentId: string, userId: string | null, name: string, previousName: string) {
  return db.$transaction(async tx => {
    if (isCloudMode()) {
      if (!userId) throw new WorkspaceError("Sign in to edit your agent.", 401);
      await requireWorkspaceAccess(tx, workspaceId, userId);
    }
    const agent = await tx.agent.findFirst({
      where: { id: agentId, workspaceId, deletedAt: null },
      select: { name: true, displayName: true, connectedByUserId: true, workspace: { select: { id: true, kind: true, personalOwnerId: true } } },
    });
    if (!agent || !canRenameAgent(agent.workspace, agent.connectedByUserId, userId)) throw new WorkspaceError("You cannot rename this agent.", 403);
    const current = agentDisplayName(agent);
    if (name === current) return current;
    if (current !== previousName) throw new WorkspaceError("The name changed. Refresh this page and try again.", 409);
    await tx.agent.update({ where: { id: agentId, workspaceId }, data: { displayName: name === agent.name ? null : name } });
    return name;
  });
}

export async function ensureReportingAgent({
  workspaceId,
  agentId,
  agentName,
  keyId,
  createdByUserId,
}: {
  workspaceId: string;
  agentId?: string | null;
  agentName: string;
  keyId?: string | null;
  createdByUserId?: string | null;
}, database: Pick<Prisma.TransactionClient, "agent" | "apiKey" | "workspace"> = db) {
  if (agentId) {
    const existing = await database.agent.findFirst({ where: { id: agentId, workspaceId, deletedAt: null } });
    if (!existing) throw new WorkspaceError("This agent was deleted.", 410);
    return existing;
  }

  const normalizedName = agentName.trim() || "My agent";
  const lookup = { workspaceId, name: normalizedName, connectedByUserId: createdByUserId ?? null, grokBot: false };
  await lockWorkspaceAgentWrites(database, workspaceId);
  const existing = await findRegisteredAgent(database, lookup);
  if (!existing && !keyId && await findDeletedRegisteredAgent(database, lookup)) {
    throw new WorkspaceError("This agent was deleted.", 410);
  }
  const agent = existing ?? await database.agent.create({ data: { workspaceId, name: normalizedName, connectedByUserId: createdByUserId } });

  if (keyId) {
    await database.apiKey.updateMany({
      where: { id: keyId, workspaceId, agentId: null, revokedAt: null },
      data: { agentId: agent.id },
    });
  }
  return agent;
}

export async function listAgentSummaries(workspaceId: string) {
  return agentSummariesForWorkspaces([workspaceId]);
}

// Recap already has the weekly counts. Avoid reading every agent's full
// history, connections and system breakdown just to label its profile link.
export async function listRecapAgents(workspaceId: string) {
  const [agents, access] = await Promise.all([
    db.agent.findMany({
      where: { workspaceId, deletedAt: null },
      select: {
        id: true, name: true, displayName: true, feedEligibleAt: true,
        connectedByUser: { select: { name: true } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    pageFeedAccess(workspaceId),
  ]);
  return agents.map(agent => ({
    id: agent.id, name: agentDisplayName(agent), connectedByName: agent.connectedByUser?.name,
    locked: access.accessFor(agent.id, agent.feedEligibleAt !== null) === "locked",
  }));
}

export async function listMyAgentSummaries(userId: string) {
  const workspaces = await listWorkspaces(userId);
  return agentSummariesForWorkspaces(workspaces.map(workspace => workspace.id), userId);
}

export async function getAccessibleAgentWorkspaceId(userId: string, agentId: string) {
  const workspaces = await listWorkspaces(userId);
  const agent = await db.agent.findFirst({
    where: { id: agentId, deletedAt: null, workspaceId: { in: workspaces.map(workspace => workspace.id) } },
    select: { workspaceId: true },
  });
  return agent?.workspaceId ?? null;
}

async function agentSummariesForWorkspaces(workspaceIds: string[], userId?: string) {
  const where = {
    workspaceId: { in: workspaceIds },
    deletedAt: null,
    ...(userId && { OR: [
      { connectedByUserId: userId },
      { connectedByUserId: null, workspace: { kind: "personal", personalOwnerId: userId } },
    ] }),
  };
  const access = new Map(await Promise.all(workspaceIds.map(async id => [id, await workspaceFeedAccess(id)] as const)));
  const visibleActions = { OR: [...access.values()].map(item => item.where) };
  const [agents, systems, connectedBots] = await Promise.all([
    db.agent.findMany({
      where,
      select: {
        id: true,
        workspaceId: true,
        name: true,
        displayName: true,
        description: true,
        platform: true,
        grokBotIdentity: true,
        connectedByUserId: true,
        connectedByUser: { select: { name: true } },
        createdAt: true,
        feedEligibleAt: true,
        expectedEveryHours: true,
        expectedByHour: true,
        graceMinutes: true,
        watchTimeZone: true,
        silencedAt: true,
        _count: { select: { actions: { where: visibleActions } } },
        actions: { where: visibleActions, select: { occurredAt: true }, orderBy: { occurredAt: "desc" }, take: 1 },
        apiKeys: { where: { revokedAt: null }, select: { id: true }, take: 1 },
      },
      orderBy: [{ createdAt: "asc" }],
    }),
    db.action.groupBy({
      where: { ...visibleActions, agentId: { not: null }, ...(userId && { agent: where }) },
      by: ["agentId", "system"],
      _count: { _all:true },
    }),
    db.action.groupBy({
      by: ["agentId"],
      where: { ...visibleActions, agent: { ...where, grokBotIdentity: { not: null } }, reportedByKey: { revokedAt: null } },
    }),
  ]);

  const connectedBotIds = new Set(connectedBots.map(({ agentId }) => agentId));
  const systemsByAgent = new Map<string, Array<{ name:string; count:number }>>();
  for (const item of systems) {
    if (!item.agentId) continue;
    const values = systemsByAgent.get(item.agentId) ?? [];
    values.push({ name:item.system, count:item._count._all });
    systemsByAgent.set(item.agentId, values);
  }
  for (const values of systemsByAgent.values()) values.sort((left, right) => right.count - left.count || left.name.localeCompare(right.name));

  return agents.map((agent) => ({
    id: agent.id,
    workspaceId: agent.workspaceId,
    name: agentDisplayName(agent),
    platform: agent.platform,
    isGrokBotSubAgent: agent.grokBotIdentity !== null,
    connectedByUserId: agent.connectedByUserId,
    connectedByName: agent.connectedByUser?.name ?? null,
    description: agent.description,
    feedAccess: access.get(agent.workspaceId)?.accessFor(agent.id, agent.feedEligibleAt !== null),
    actionCount: agent._count.actions,
    lastActive: agent.actions[0]?.occurredAt ?? null,
    systems: (systemsByAgent.get(agent.id) ?? []).map((system) => system.name),
    mostLikely: systemsByAgent.get(agent.id)?.[0]?.name
      ? `Most likely to be changing things in ${systemsByAgent.get(agent.id)![0].name}.`
      : "Waiting for its first recorded action.",
    connectedToMonologue: agent.apiKeys.length > 0 || connectedBotIds.has(agent.id),
    expectedEveryHours: agent.expectedEveryHours,
    expectedByHour: agent.expectedByHour,
    graceMinutes: agent.graceMinutes,
    watchTimeZone: agent.watchTimeZone,
    silencedAt: agent.silencedAt,
  })).sort((left, right) => {
    const leftTime = left.lastActive?.getTime() ?? 0;
    const rightTime = right.lastActive?.getTime() ?? 0;
    return rightTime - leftTime;
  });
}

export async function getAgentProfile(workspaceId: string, agentId: string) {
  const agent = await db.agent.findFirst({
    where: { id: agentId, workspaceId, deletedAt: null },
    select: {
      id: true,
      name: true,
      displayName: true,
      description: true,
      platform: true,
      grokBotIdentity: true,
      connectedByUser: { select: { name: true } },
      createdAt: true,
      expectedEveryHours: true,
      expectedByHour: true,
      graceMinutes: true,
      watchTimeZone: true,
      silencedAt: true,
      apiKeys: { where: { revokedAt: null }, select: { id: true }, take: 1 },
    },
  });
  if (!agent) return null;

  const access = await pageFeedAccess(workspaceId);
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const where = { AND: [access.where, { agentId }] };
  // Read the typed date column directly. SQLite MIN/MAX lose its type and
  // libSQL cannot decode the resulting integer for older millisecond dates.
  const [firstAction, actionsLastSevenDays, systemGroups, categoryGroups, verbGroups, recentActions, botConnection] = await Promise.all([
    db.action.findFirst({ where, select: { occurredAt: true }, orderBy: { occurredAt: "asc" } }),
    db.action.count({ where: { ...where, occurredAt: { gte: sevenDaysAgo } } }),
    db.action.groupBy({ by: ["system"], where, _count: { _all: true } }),
    db.action.groupBy({ by: ["category"], where, _count: { _all: true } }),
    db.action.groupBy({ by: ["verb"], where, _count: { _all: true } }),
    db.action.findMany({ where, select: timelineFields, orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }, { id: "desc" }], take: 12 }),
    agent.grokBotIdentity ? db.action.findFirst({ where: { ...where, reportedByKey: { revokedAt: null } }, select: { id: true } }) : null,
  ]);

  const byCount = <T extends { count: number }>(left: T, right: T) => right.count - left.count;
  return {
    id: agent.id,
    name: agentDisplayName(agent),
    canonicalName: agent.name,
    platform: agent.platform,
    connectedByName: agent.connectedByUser?.name ?? null,
    description: agent.description,
    connectedToMonologue: agent.apiKeys.length > 0 || Boolean(botConnection),
    totalActions: systemGroups.reduce((sum, group) => sum + group._count._all, 0),
    actionsLastSevenDays,
    firstSeen: firstAction?.occurredAt ?? agent.createdAt,
    lastActive: recentActions[0]?.occurredAt ?? null,
    expectedEveryHours: agent.expectedEveryHours,
    expectedByHour: agent.expectedByHour,
    graceMinutes: agent.graceMinutes,
    watchTimeZone: agent.watchTimeZone,
    silencedAt: agent.silencedAt,
    systems: systemGroups.map((item) => ({ name: item.system, count: item._count._all })).sort(byCount),
    categories: categoryGroups.map((item) => ({ name: item.category, count: item._count._all })).sort(byCount),
    commonActions: verbGroups.map((item) => ({ name: item.verb, count: item._count._all })).sort(byCount).slice(0, 6),
    recentActions: recentActions.map(action => ({ ...action, agentName: agentDisplayName(agent), metadata: knownChange(action.metadata) })),
  };
}
