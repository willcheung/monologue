import { activateAgentFeed } from "./agent-feed-activation";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import type { Prisma } from "@prisma/client";
import { credentialMembershipValid, requireWorkspaceAccess, WorkspaceError } from "./workspace-access";
import { isCloudMode, LOCAL_WORKSPACE_ID } from "./runtime";

import { DEFAULT_AGENT_SCOPES, LEGACY_AGENT_SCOPES } from "./agent-scopes";
export { ACTION_READ_SCOPE, ACTION_WRITE_SCOPE, DEFAULT_AGENT_SCOPES, LEGACY_AGENT_SCOPES } from "./agent-scopes";

function hashKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

type ApiKeyOptions = {
  agentId?: string;
  createdByUserId?: string;
  scopes?: string;
};

export function manageableApiKeysWhere(context: {
  workspace: { id: string };
  user: { id: string };
  role: "owner" | "member";
}) {
  return {
    workspaceId: context.workspace.id,
    ...(context.role === "member" && { createdByUserId: context.user.id }),
  };
}

export function prepareWorkspaceApiKey(workspaceId: string, name: string, options: ApiKeyOptions = {}) {
  const key = `mlg_live_${randomBytes(24).toString("base64url")}`;
  const normalizedName = name.trim() || "My agent";
  return {
    key,
    data: {
      workspaceId,
      name: normalizedName,
      prefix: key.slice(0, 16),
      keyHash: hashKey(key),
      scopes: options.scopes ?? DEFAULT_AGENT_SCOPES,
      agentId: options.agentId,
      createdByUserId: options.createdByUserId,
    },
  };
}

export async function createWorkspaceAgentApiKey(workspaceId: string, name: string, createdByUserId: string) {
  return db.$transaction(async (transaction) => {
    await requireWorkspaceAccess(transaction, workspaceId, createdByUserId);
    const normalizedName = name.trim() || "My agent";
    const existing = await transaction.agent.findFirst({
      where: { workspaceId, name: normalizedName, connectedByUserId: createdByUserId, grokBotIdentity: null, deletedAt: null },
      orderBy: { createdAt: "asc" },
    });
    const agent = existing ?? await transaction.agent.create({
      data: { workspaceId, name: normalizedName, connectedByUserId: createdByUserId },
    });
    const prepared = prepareWorkspaceApiKey(workspaceId, agent.name, {
      agentId: agent.id,
      createdByUserId,
    });
    const record = await transaction.apiKey.create({ data: prepared.data });
    await activateAgentFeed(transaction, workspaceId, agent.id);
    return { id: record.id, key: prepared.key, prefix: record.prefix, name: record.name, createdAt: record.createdAt };
  });
}

export async function requireActiveReportingKey(database: Pick<Prisma.TransactionClient, "apiKey">, workspaceId: string, keyId: string | null) {
  if (!keyId) return;
  const key = await database.apiKey.findFirst({
    where: { workspaceId, id: keyId, revokedAt: null },
    select: { id: true },
  });
  if (!key) throw new WorkspaceError("This agent connection was revoked.", 401);
}

export function hasApiScope(credential: { scopes: string }, scope: string) {
  return credential.scopes.split(/\s+/).includes(scope);
}

export async function authenticateApiRequest(request: Request) {
  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  if (!token) return null;

  if (!isCloudMode()) {
    const configured = process.env.MONOLOGUE_API_KEY;
    return configured && safeEqual(token, configured)
      ? { workspaceId: LOCAL_WORKSPACE_ID, keyId: null, agentId: null, agentName: null, scopes: LEGACY_AGENT_SCOPES, createdByUserId: null }
      : null;
  }

  const key = await db.apiKey.findUnique({
    where: { keyHash: hashKey(token) },
    include: { agent: { select: { id: true, name: true } } },
  });
  if (!key || key.revokedAt || !await credentialMembershipValid(db, key)) return null;
  await db.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
  return {
    workspaceId: key.workspaceId,
    keyId: key.id,
    agentId: key.agent?.id ?? null,
    agentName: key.agent?.name ?? key.name,
    scopes: key.scopes,
    createdByUserId: key.createdByUserId,
  };
}
