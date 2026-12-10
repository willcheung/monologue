import { createHash } from "node:crypto";
import { z } from "zod";
import { attributeSelfReportedAction, type ActionInput } from "./action-schema";
import { createAction } from "./actions";
import { requireActiveReportingKey } from "./api-keys";
import { WorkspaceError } from "./workspace-access";
import { type authenticateMcpRequest, withMcpWriteTransaction } from "./mcp-oauth";

export const grokBotNameSchema = z.string().trim().min(1).max(100);

type Connection = NonNullable<Awaited<ReturnType<typeof authenticateMcpRequest>>>;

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

    const profile = await tx.agent.upsert({
      where: { grokBotIdentity: identity },
      create: { grokBotIdentity: identity, workspaceId, connectedByUserId, platform: "Grok Bot", name: reportedName ?? fallbackName },
      update: { grokBotIdentity: identity },
      select: { id: true, name: true, deletedAt: true },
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
