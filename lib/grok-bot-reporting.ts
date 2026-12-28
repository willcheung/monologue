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
export const GROK_BOT_IDENTITY_METADATA_KEY = "monologueGrokBotIdentity";

type Connection = NonNullable<Awaited<ReturnType<typeof authenticateMcpRequest>>>;
type GrokBotDatabase = Pick<Prisma.TransactionClient, "agent" | "action" | "workspace">;
type GrokBotProfile = { id: string; name: string; workspaceId: string; deletedAt: Date | null };

function isUniqueConflict(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function recordedDigest(metadata: Prisma.JsonValue | null | undefined) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const value = metadata[GROK_BOT_IDENTITY_METADATA_KEY];
  return typeof value === "string" ? value : null;
}

function reuseGrokBotProfile(profile: GrokBotProfile, workspaceId: string) {
  if (profile.workspaceId !== workspaceId) return null;
  if (profile.deletedAt) throw new WorkspaceError("This agent was deleted.", 410);
  return { id: profile.id, name: profile.name, deletedAt: profile.deletedAt };
}

async function findAgentByRecordedDigest(
  tx: GrokBotDatabase,
  workspaceId: string,
  connectedByUserId: string,
  identity: string,
) {
  const rows = await tx.action.findMany({
    where: { workspaceId, agent: { connectedByUserId, grokBotIdentity: { not: null } } },
    select: { metadata: true, agent: { select: { id: true, name: true, workspaceId: true, deletedAt: true } } },
    orderBy: { createdAt: "asc" },
  });
  return rows.find(row => recordedDigest(row.metadata) === identity)?.agent ?? null;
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

  const recorded = await findAgentByRecordedDigest(tx, workspaceId, connectedByUserId, identity);
  if (recorded) {
    // A rotated digest stays attached to the live profile. Soft-deleted rows stay deleted.
    if (!recorded.deletedAt) {
      const reused = reuseGrokBotProfile(recorded, workspaceId);
      if (reused) return reused;
    }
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

  const lockedRecorded = await findAgentByRecordedDigest(tx, workspaceId, connectedByUserId, identity);
  if (lockedRecorded && !lockedRecorded.deletedAt) {
    const reused = reuseGrokBotProfile(lockedRecorded, workspaceId);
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
      return { id: candidate.id, name: candidate.name, deletedAt: candidate.deletedAt };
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
    const stampedInput = {
      ...input,
      metadata: { ...(input.metadata ?? {}), [GROK_BOT_IDENTITY_METADATA_KEY]: identity },
    };
    const report = await createAction(attributeSelfReportedAction(stampedInput, reportingAgent), workspaceId, keyId, tx);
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
