import type { BillingAccount, Prisma } from "@prisma/client";
import { cache } from "react";
import { billingEnabled, INCLUDED_AGENTS, INCLUDED_WORKSPACES } from "./billing-config";
import { db } from "./db";

type BillingDatabase = Pick<Prisma.TransactionClient, "workspace" | "billingAccount" | "agent">;
type BillingStatus = Pick<BillingAccount, "status" | "quantity" | "paidThrough"> | null;

export function paidQuantity(account: BillingStatus, now = new Date()) {
  if (!account || !["active", "past_due"].includes(account.status)) return 0;
  return account.paidThrough && account.paidThrough > now ? account.quantity : 0;
}

export function ownedWorkspaces(ownerId: string, database: BillingDatabase = db) {
  return database.workspace.findMany({
    where: { ownerId },
    orderBy: [{ billingLegacyAccess: "desc" }, { kind: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { id: true, billingLegacyAccess: true },
  });
}

export async function billingUsage(ownerId: string, database: BillingDatabase = db) {
  const [agents, legacyAgents, workspaces] = await Promise.all([
    database.agent.count({ where: { workspace: { ownerId }, deletedAt: null, billingLegacyAccess: false, feedEligibleAt: { not: null } } }),
    database.agent.count({ where: { workspace: { ownerId }, deletedAt: null, billingLegacyAccess: true } }),
    ownedWorkspaces(ownerId, database),
  ]);
  const includedAgents = Math.max(INCLUDED_AGENTS, legacyAgents);
  const includedWorkspaces = Math.max(INCLUDED_WORKSPACES, workspaces.filter(workspace => workspace.billingLegacyAccess).length);
  const quantity = Math.max(1, agents + legacyAgents - includedAgents);
  return { agents: agents + legacyAgents, workspaces: workspaces.length, includedAgents, includedWorkspaces, quantity };
}

export type AgentFeedAccess = "included" | "paid" | "locked" | "waiting";
export type WorkspaceFeedAccess = {
  where: Prisma.ActionWhereInput;
  locked: boolean;
  accessFor: (agentId: string, eligible?: boolean) => AgentFeedAccess | undefined;
};

// Server components rendering the same workspace share one decision for this
// request only. Writes, transactions and API handlers always check independently.
export const pageFeedAccess = cache((workspaceId: string) => workspaceFeedAccess(workspaceId));

export async function workspaceFeedAccess(workspaceId: string, database: BillingDatabase = db): Promise<WorkspaceFeedAccess> {
  if (!billingEnabled()) return { where: { workspaceId }, locked: false, accessFor: () => undefined };

  const workspace = await database.workspace.findUnique({
    where: { id: workspaceId },
    select: { ownerId: true, owner: { select: { billingAccount: true } } },
  });
  const seats = paidQuantity(workspace?.owner?.billingAccount ?? null);
  const workspaces = workspace?.ownerId ? await ownedWorkspaces(workspace.ownerId, database) : [];
  const eligibleWorkspaces = seats > 0 ? workspaces : workspaces.filter((owned, index) => owned.billingLegacyAccess || index < INCLUDED_WORKSPACES);
  // An ownerless hosted workspace must never fall through to unrestricted reads.
  const locked = !eligibleWorkspaces.some(({ id }) => id === workspaceId);
  const where = { workspaceId: { in: eligibleWorkspaces.map(({ id }) => id) } };
  const legacy = locked ? [] : await database.agent.findMany({
    where: { ...where, deletedAt: null, billingLegacyAccess: true },
    select: { id: true, workspaceId: true },
  });
  const freeSeats = Math.max(0, INCLUDED_AGENTS - legacy.length);
  const eligible = locked || freeSeats + seats === 0 ? [] : await database.agent.findMany({
    where: { ...where, deletedAt: null, billingLegacyAccess: false, feedEligibleAt: { not: null } },
    orderBy: [{ feedEligibleAt: "asc" }, { id: "asc" }],
    take: freeSeats + seats,
    select: { id: true, workspaceId: true },
  });
  const allowed = new Map<string, AgentFeedAccess>();
  for (const agent of legacy) if (agent.workspaceId === workspaceId) allowed.set(agent.id, "included");
  eligible.forEach((agent, index) => {
    if (agent.workspaceId === workspaceId) allowed.set(agent.id, index < freeSeats ? "included" : "paid");
  });
  return {
    where: locked ? { workspaceId, agentId: { in: [] } } : {
      workspaceId, AND: [{ OR: [
        { agentId: { in: [...allowed.keys()] } },
        { agentId: null, billingLegacyHistory: true },
        // Previously readable reports remain available without using an active feed.
        { agent: { deletedAt: { not: null }, deletedFeedAccess: { in: seats > 0 ? ["included", "paid"] : ["included"] } } },
      ] }],
    },
    locked,
    accessFor: (agentId, started = true) => allowed.get(agentId) ?? (locked || started ? "locked" : "waiting"),
  };
}
