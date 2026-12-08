import "server-only";
import { db } from "./db";
import { isCloudMode } from "./runtime";
import { selectReportingConnections } from "./reporting-connections";

export async function listReportingConnections(workspaceId: string, now = new Date()) {
  if (!isCloudMode()) return process.env.MONOLOGUE_API_KEY ? [{ name: "Your API key", kind: "rest" as const }] : [];
  const keys = await db.apiKey.findMany({
    where: { workspaceId, revokedAt: null },
    orderBy: { createdAt: "desc" },
    select: {
      name: true, prefix: true, scopes: true, revokedAt: true, createdAt: true,
      agent: { select: { name: true, displayName: true } },
      oauthCodes: { select: { consumedAt: true } },
      oauthTokens: { select: { rotatedAt: true, refreshExpiresAt: true } },
    },
  });
  return selectReportingConnections(keys, now);
}
