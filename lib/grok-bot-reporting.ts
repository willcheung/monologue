import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { lockWorkspaceAgentWrites } from "./agent-identity";
import { agentNamesMatch, platformsCompatible } from "./agent-names";
import { attributeSelfReportedAction, type ActionInput } from "./action-schema";
import { createAction } from "./actions";
import { requireActiveReportingKey } from "./api-keys";
import { WorkspaceError } from "./workspace-access";
import { type authenticateMcpRequest, withMcpWriteTransaction } from "./mcp-oauth";

export const grokBotNameSchema = z.string().trim().min(1).max(100);

type Connection = NonNullable<Awaited<ReturnType<typeof authenticateMcpRequest>>>;
type GrokBotDatabase = Pick<Prisma.TransactionClient, "agent" | "action" | "workspace">;

function isUniqueConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function reuseGrokBotProfile(
  profile: { id: string; name: string; workspaceId: string; deletedAt: Date | null },
  workspaceId: string,
) {
  if (profile.workspaceId !== workspaceId) return null;
  if (profile.deletedAt) throw new WorkspaceError("This agent was deleted.", 410);
  return { id: profile.id, name: profile.name, deletedAt: profile.deletedAt };
}

async function resolveGrokBotProfile(
  tx: GrokBotDatabase,
  {
    workspaceId,
    connectedByUserId,
    identity,
    reportedName,
    fallbackName,
    keyId,
  }: {
    workspaceId: string;
    connectedByUserId: string;
    identity: string;
    reportedName: string | undefined;
    fallbackName: string;
    keyId: string;
  },
) {
  const existingIdentity = await tx.agent.findUnique({
    where: { grokBotIdentity: identity },
    select: { id: true, name: true, workspaceId: true, deletedAt: true },
  });
  if (existingIdentity) {
    const reused = reuseGrokBotProfile(existingIdentity, workspaceId);
    if (reused) return reused;
  }

  await lockWorkspaceAgentWrites(tx, workspaceId);

  const lockedIdentity = await tx.agent.findUnique({
    where: { grokBotIdentity: identity },
    select: { id: true, name: true, workspaceId: true, deletedAt: true },
  });
  if (lockedIdentity) {
    const reused = reuseGrokBotProfile(lockedIdentity, workspaceId);
    if (reused) return reused;
  }

  // Conversation IDs can change when a shared Grok Bot OAuth grant is renewed.
  // Match the previously registered Bot by name in this workspace, but only if
  // that profile has not already reported through the current grant.
  if (reportedName) {
    const candidates = (await tx.agent.findMany({
      where: { workspaceId, connectedByUserId, deletedAt: null, grokBotIdentity: { not: null } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    })).filter(agent => agentNamesMatch(agent.name, reportedName) && platformsCompatible(agent.platform, "Grok Bot"));
    for (const candidate of candidates) {
      const reportedOnGrant = await tx.action.findFirst({
        where: { workspaceId, agentId: candidate.id, reportedByKeyId: keyId },
        select: { id: true },
      });
      if (reportedOnGrant) continue;
      try {
        return await tx.agent.update({
          where: { id: candidate.id },
          data: { grokBotIdentity: identity, platform: "Grok Bot", connectedByUserId },
          select: { id: true, name: true, deletedAt: true },
        });
      } catch (error) {
        if (!isUniqueConflict(error)) throw error;
        const raced = await tx.agent.findUnique({
          where: { grokBotIdentity: identity },
          select: { id: true, name: true, workspaceId: true, deletedAt: true },
        });
        if (raced) {
          const reused = reuseGrokBotProfile(raced, workspaceId);
          if (reused) return reused;
        }
        throw error;
      }
    }
  }

  try {
    return await tx.agent.create({
      data: {
        grokBotIdentity: identity, workspaceId, connectedByUserId, platform: "Grok Bot",
        name: reportedName ?? fallbackName,
      },
      select: { id: true, name: true, deletedAt: true },
    });
  } catch (error) {
    if (!isUniqueConflict(error)) throw error;
    const raced = await tx.agent.findUnique({
      where: { grokBotIdentity: identity },
      select: { id: true, name: true, workspaceId: true, deletedAt: true },
    });
    if (!raced) throw error;
    const reused = reuseGrokBotProfile(raced, workspaceId);
    if (!reused) throw error;
    return reused;
  }
}

export async function reportMcpAction(
  input: ActionInput,
  connection: Connection,
  metadata: Record<string, unknown> | undefined,
  grokBotName: string | undefined,
) {
  const { workspaceId, keyId, agent, connectedByUserId, usesCursorConnector } = connection;
  const conversationId = metadata?.["gen_ai.conversation.id"];
  const toolCallId = metadata?.["gen_ai.tool.call.id"];
  if (!usesCursorConnector || !connectedByUserId ||
    typeof conversationId !== "string" || !/^[a-zA-Z0-9_-]{64}$/.test(conversationId) ||
    typeof toolCallId !== "string" || !toolCallId || toolCallId.length > 256) {
    return withMcpWriteTransaction(async tx => {
      await requireActiveReportingKey(tx, workspaceId, keyId);
      return createAction(attributeSelfReportedAction(input, agent), workspaceId, keyId, tx);
    });
  }

  // Connector metadata distinguishes reporters inside a grant. The grant alone
  // determines scope, membership and workspace. Keep the provider ID private.
  const identity = createHash("sha256").update(JSON.stringify([workspaceId, connectedByUserId, conversationId])).digest("hex");
  const reportedName = grokBotName ?? grokBotNameSchema.safeParse(input.metadata?.grokBotName).data;
  const fallbackName = `Grok Bot ${identity.slice(0, 6)}`;
  return withMcpWriteTransaction(async tx => {
    await requireActiveReportingKey(tx, workspaceId, keyId);
    if (input.externalId) {
      // Reports filed before per-Bot profiles keep their original attribution.
      const previous = await tx.action.findFirst({
        where: { workspaceId, agentId: agent.id, reportedByKeyId: keyId, system: input.system, externalId: input.externalId },
      });
      if (previous) return { action: previous, duplicate: true };
    }

    const profile = await resolveGrokBotProfile(tx, {
      workspaceId, connectedByUserId, identity, reportedName, fallbackName, keyId,
    });
    if (profile.deletedAt) throw new WorkspaceError("This agent was deleted.", 410);
    const reportingAgent = { id: profile.id, name: reportedName ?? profile.name };
    const report = await createAction(attributeSelfReportedAction(input, reportingAgent), workspaceId, keyId, tx);
    // Only a newly reported rename supersedes a local display name. Retries can carry old names.
    if (!report.duplicate && reportingAgent.name !== profile.name) {
      await tx.agent.update({
        where: { id: profile.id },
        data: { name: reportingAgent.name, displayName: null },
      });
    }
    return report;
  });
}
