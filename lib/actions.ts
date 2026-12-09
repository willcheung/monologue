import { workspaceFeedAccess } from "./billing-access";
import { activateAgentFeed } from "./agent-feed-activation";
import { actionAgent, withAgentName } from "./agent-names";
import { Prisma } from "@prisma/client";
import { db } from "./db";
import type { ActionInput } from "./action-schema";
import { CATEGORIES, STATUSES } from "./constants";
import { isCloudMode, LOCAL_WORKSPACE_ID } from "./runtime";
import { actionDateBounds } from "./action-dates";

export type ActionFilters = {
  agent?: string;
  agentId?: string;
  category?: string;
  status?: string;
  system?: string;
  project?: string;
  from?: string;
  to?: string;
  search?: string;
};

export function buildActionWhere(filters: ActionFilters, workspaceId = LOCAL_WORKSPACE_ID, includeReportedName = false): Prisma.ActionWhereInput {
  const search = filters.search?.trim();
  const { from, to } = actionDateBounds(filters.from, filters.to);

  return {
    workspaceId,
    ...(filters.agent && { AND: { OR: [
      { agent: { displayName: filters.agent } },
      { agent: { displayName: null, name: filters.agent } },
      includeReportedName ? { agentName: filters.agent } : { agentId: null, agentName: filters.agent },
    ] } }),
    ...(filters.agentId && { agentId: filters.agentId }),
    ...(filters.category && CATEGORIES.includes(filters.category as (typeof CATEGORIES)[number]) && { category: filters.category }),
    ...(filters.status && STATUSES.includes(filters.status as (typeof STATUSES)[number]) && { status: filters.status }),
    ...(filters.system && { system: filters.system }),
    ...(filters.project && { project: filters.project }),
    ...((from || to) && { occurredAt: { ...(from && { gte: from }), ...(to && { lte: to }) } }),
    ...(search && {
      OR: [
        ...["summary", "objectName", "system", "project", "agentName"].map(field => ({ [field]: { contains: search } })),
        { agent: { displayName: { contains: search } } },
      ],
    }),
  };
}

export async function listActions(filters: ActionFilters = {}, workspaceId = LOCAL_WORKSPACE_ID) {
  const { where } = await workspaceFeedAccess(workspaceId);
  const actions = await db.action.findMany({ where: { AND: [where, buildActionWhere(filters, workspaceId, true)] }, include: { agent: actionAgent, reportedByUser: { select: { name: true } } }, orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }] });
  return actions.map(withAgentName);
}

function actionIdentity(input: ActionInput, workspaceId: string): Prisma.ActionWhereInput {
  return {
    workspaceId,
    system: input.system,
    externalId: input.externalId!,
    ...(input.agentId
      ? { agentId: input.agentId }
      : { agentName: input.agentName, agentId: null }),
  };
}

export async function createAction(
  input: ActionInput,
  workspaceId = LOCAL_WORKSPACE_ID,
  reportedByKeyId: string | null = null,
  database: Pick<Prisma.TransactionClient, "action" | "apiKey" | "agent"> = db,
) {
  if (input.externalId) {
    const existing = await database.action.findFirst({ where: actionIdentity(input, workspaceId) });
    if (existing) {
      if (isCloudMode()) await activateAgentFeed(database, workspaceId, existing.agentId, existing.createdAt);
      return { action: existing, duplicate: true };
    }
  }

  const reporter = reportedByKeyId ? await database.apiKey.findFirst({ where: { id: reportedByKeyId, workspaceId }, select: { createdByUserId: true } }) : null;
  try {
    const action = await database.action.create({
      data: {
        ...input,
        workspaceId,
        reportedByKeyId,
        reportedByUserId: reporter?.createdByUserId ?? null,
        occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
        metadata: input.metadata as Prisma.InputJsonValue | undefined,
      },
    });
    if (isCloudMode()) await activateAgentFeed(database, workspaceId, action.agentId, action.createdAt);
    return { action, duplicate: false };
  } catch (error) {
    if (input.externalId && error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const action = await database.action.findFirstOrThrow({ where: actionIdentity(input, workspaceId) });
      if (isCloudMode()) await activateAgentFeed(database, workspaceId, action.agentId, action.createdAt);
      return { action, duplicate: true };
    }
    throw error;
  }
}
