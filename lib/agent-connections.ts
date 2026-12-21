import { activateAgentFeed } from "./agent-feed-activation";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import { requireWorkspaceAccess, workspaceAccess } from "./workspace-access";
import { ACTION_WRITE_SCOPE, prepareWorkspaceApiKey } from "./api-keys";
import { CONNECTION_LIFETIME_SECONDS, CONNECTION_POLL_INTERVAL_SECONDS } from "./connect-schema";

const CONNECTION_LIFETIME_MS = CONNECTION_LIFETIME_SECONDS * 1000;
export { CONNECTION_LIFETIME_SECONDS, CONNECTION_POLL_INTERVAL_SECONDS };

function hashSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

function safeSecretMatch(secret: string, expectedHash: string) {
  const actual = Buffer.from(hashSecret(secret));
  const expected = Buffer.from(expectedHash);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function createAgentConnection({
  agentName,
  platform,
  skillVersion,
}: {
  agentName: string;
  platform?: string;
  skillVersion?: string;
}) {
  const deviceCode = randomBytes(32).toString("base64url");
  const approvalCode = randomBytes(24).toString("base64url");
  const connection = await db.agentConnection.create({
    data: {
      agentName: agentName.trim(),
      platform,
      skillVersion,
      deviceCodeHash: hashSecret(deviceCode),
      approvalCodeHash: hashSecret(approvalCode),
      expiresAt: new Date(Date.now() + CONNECTION_LIFETIME_MS),
    },
  });
  return { connection, deviceCode, approvalCode };
}

export async function getAgentConnectionForApproval(id: string, approvalCode: string) {
  const connection = await db.agentConnection.findUnique({ where: { id } });
  if (!connection || !safeSecretMatch(approvalCode, connection.approvalCodeHash)) return null;
  return connection;
}

export async function approveAgentConnection(id: string, approvalCode: string, workspaceId: string, approvedByUserId: string, scopes = ACTION_WRITE_SCOPE) {
  await requireWorkspaceAccess(db, workspaceId, approvedByUserId);
  const connection = await getAgentConnectionForApproval(id, approvalCode);
  if (!connection) return { status: "invalid" as const };
  if (connection.expiresAt <= new Date()) return { status: "expired" as const };
  if (connection.status === "claimed") return { status: "claimed" as const };
  if (connection.status === "approved") {
    return connection.workspaceId === workspaceId
      ? { status: "approved" as const }
      : { status: "invalid" as const };
  }

  const result = await db.agentConnection.updateMany({
    where: { id, status: "pending", workspaceId: null },
    data: { status: "approved", workspaceId, approvedByUserId, approvedAt: new Date(), approvedScopes: scopes },
  });
  return result.count ? { status: "approved" as const } : { status: "invalid" as const };
}

export async function claimAgentConnection(id: string, deviceCode: string) {
  return db.$transaction(async (transaction) => {
    const connection = await transaction.agentConnection.findUnique({ where: { id } });
    if (!connection || !safeSecretMatch(deviceCode, connection.deviceCodeHash)) {
      return { status: "invalid" as const };
    }
    if (connection.expiresAt <= new Date()) return { status: "expired" as const };
    if (connection.status === "pending") return { status: "pending" as const };
    if (connection.status !== "approved" || !connection.workspaceId) {
      return { status: "claimed" as const };
    }

    if (!connection.approvedByUserId || !await workspaceAccess(transaction, connection.workspaceId, connection.approvedByUserId)) return { status: "invalid" as const };

    const claimed = await transaction.agentConnection.updateMany({
      where: { id, status: "approved", workspaceId: connection.workspaceId },
      data: { status: "claimed", claimedAt: new Date() },
    });
    if (!claimed.count) return { status: "claimed" as const };

    const existingAgent = await transaction.agent.findFirst({
      where: {
        workspaceId: connection.workspaceId,
        name: connection.agentName,
        connectedByUserId: connection.approvedByUserId,
        grokBotIdentity: null,
        deletedAt: null,
        OR: connection.platform ? [{ platform: connection.platform }, { platform: null }] : [{ platform: null }],
      },
      orderBy: { createdAt: "asc" },
    });
    const agent = existingAgent
      ? await transaction.agent.update({
          where: { id: existingAgent.id },
          data: {
            platform: connection.platform ?? existingAgent.platform,
            skillVersion: connection.skillVersion,
            connectedByUserId: connection.approvedByUserId,
          },
        })
      : await transaction.agent.create({
          data: {
            workspaceId: connection.workspaceId,
            name: connection.agentName,
            platform: connection.platform,
            skillVersion: connection.skillVersion,
            connectedByUserId: connection.approvedByUserId,
          },
        });
    const prepared = prepareWorkspaceApiKey(connection.workspaceId, connection.agentName, {
      agentId: agent.id,
      createdByUserId: connection.approvedByUserId ?? undefined,
      scopes: connection.approvedScopes,
    });
    const key = await transaction.apiKey.create({ data: prepared.data });
    if (key.scopes.split(/\s+/).includes("actions:write")) await activateAgentFeed(transaction, connection.workspaceId, agent.id);
    return {
      status: "connected" as const,
      key: prepared.key,
      keyId: key.id,
      agentName: connection.agentName,
    };
  });
}
