import type { Prisma } from "@prisma/client";
import { agentNamesMatch, platformsCompatible } from "./agent-names";

type AgentLookup = {
  workspaceId: string;
  name: string;
  connectedByUserId: string | null;
  platform?: string | null;
  grokBot?: boolean;
};

export async function lockWorkspaceAgentWrites(
  database: Pick<Prisma.TransactionClient, "workspace">,
  workspaceId: string,
) {
  await database.workspace.update({
    where: { id: workspaceId },
    data: { updatedAt: new Date() },
  });
}

export async function findRegisteredAgent(
  database: Pick<Prisma.TransactionClient, "agent">,
  { workspaceId, name, connectedByUserId, platform, grokBot = false }: AgentLookup,
) {
  const candidates = await database.agent.findMany({
    where: {
      workspaceId,
      connectedByUserId,
      deletedAt: null,
      grokBotIdentity: grokBot ? { not: null } : null,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return candidates.find(agent => agentNamesMatch(agent.name, name) && platformsCompatible(agent.platform, platform)) ?? null;
}

export async function findDeletedRegisteredAgent(
  database: Pick<Prisma.TransactionClient, "agent">,
  { workspaceId, name, connectedByUserId, platform, grokBot = false }: AgentLookup,
) {
  const candidates = await database.agent.findMany({
    where: {
      workspaceId,
      connectedByUserId,
      deletedAt: { not: null },
      grokBotIdentity: grokBot ? { not: null } : null,
    },
    select: { id: true, name: true, platform: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return candidates.find(agent => agentNamesMatch(agent.name, name) && platformsCompatible(agent.platform, platform)) ?? null;
}

export async function resolveRegisteredAgent(
  database: Pick<Prisma.TransactionClient, "agent" | "workspace">,
  {
    workspaceId,
    name,
    connectedByUserId,
    platform,
    skillVersion,
  }: {
    workspaceId: string;
    name: string;
    connectedByUserId: string | null;
    platform?: string | null;
    skillVersion?: string | null;
  },
) {
  const trimmedName = name.trim() || "My agent";
  await lockWorkspaceAgentWrites(database, workspaceId);
  const existing = await findRegisteredAgent(database, {
    workspaceId, name: trimmedName, connectedByUserId, platform, grokBot: false,
  });
  if (existing) {
    if (platform || skillVersion) {
      return database.agent.update({
        where: { id: existing.id },
        data: {
          platform: platform ?? existing.platform,
          skillVersion: skillVersion ?? existing.skillVersion,
          connectedByUserId: connectedByUserId ?? existing.connectedByUserId,
        },
      });
    }
    return existing;
  }
  return database.agent.create({
    data: {
      workspaceId,
      name: trimmedName,
      platform: platform ?? undefined,
      skillVersion: skillVersion ?? undefined,
      connectedByUserId,
    },
  });
}
