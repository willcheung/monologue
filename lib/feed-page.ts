import { workspaceFeedAccess, type WorkspaceFeedAccess } from "./billing-access";
import { agentDisplayName, actionAgent, actionAgentWithBotIdentity, privateAgentLabels, sharedGrokBotName, withFeedAgentName } from "./agent-names";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { buildActionWhere } from "./actions";
import type { FeedFilters } from "./feed-query";
import { db } from "./db";
import { knownChange, timelineFields } from "./timeline";

const pageSize = 25;
const cursorSchema = z.object({ occurredAt: z.iso.datetime().pipe(z.coerce.date()), createdAt: z.iso.datetime().pipe(z.coerce.date()), id: z.string().min(1).max(200) });

export function decodeFeedCursor(value: string) {
  if (value.length > 1500 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
  } catch {
    return null;
  }
}

type FeedCursor = z.infer<typeof cursorSchema>;

function afterCursor({ occurredAt, createdAt, id }: FeedCursor): Prisma.ActionWhereInput {
  // The leading timestamp range lets SQLite seek directly into the timeline index.
  return {
    occurredAt: { lte: occurredAt },
    OR: [
      { occurredAt: { lt: occurredAt } },
      { occurredAt, createdAt: { lt: createdAt } },
      { occurredAt, createdAt, id: { lt: id } },
    ],
  };
}

export async function listFeedPage(workspaceId: string, filters: FeedFilters, access: WorkspaceFeedAccess, cursor?: FeedCursor) {
  const botScoped = filters.grokBotName !== undefined;
  const where = [access.where, buildActionWhere(
    botScoped ? { ...filters, agent: undefined } : filters, workspaceId,
  )];
  if (botScoped && !filters.agentId) where.push({ agentId: null, agentName: filters.agent });
  // SQLite can discard obvious non-matches before returning rows. Keep the exact
  // trim and case comparison below for historical values and LIKE wildcards.
  if (filters.grokBotName && !filters.grokBotName.includes("\0")) {
    where.push({ metadata: { path: "$.grokBotName", string_contains: filters.grokBotName } });
  }
  // A review shortcut, never an extra status that agents can report.
  if (filters.status === "attention") where.push({ status: { in: ["failed", "pending"] }, triageState: null });
  const take = botScoped ? 100 : pageSize + 1;
  const loadRows = (after?: FeedCursor) => db.action.findMany({
    where: { AND: after ? [...where, afterCursor(after)] : where },
    orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take,
    select: { ...timelineFields, createdAt: true, agent: actionAgentWithBotIdentity },
  });
  let batch = await loadRows(cursor);
  const rows = botScoped ? batch.filter(row => sharedGrokBotName(row) === filters.grokBotName) : batch;
  // Legacy metadata can contain padded names. Match them before taking a page.
  while (botScoped && rows.length <= pageSize && batch.length === take) {
    batch = await loadRows(batch.at(-1));
    rows.push(...batch.filter(row => sharedGrokBotName(row) === filters.grokBotName));
  }
  const actions = rows.slice(0, pageSize);
  const last = actions.at(-1);
  const nextCursor = rows.length > pageSize && last
    ? Buffer.from(JSON.stringify({ occurredAt: last.occurredAt, createdAt: last.createdAt, id: last.id })).toString("base64url")
    : null;
  return { actions: actions.map(row => ({ ...withFeedAgentName(row, filters.grokBotName), metadata: knownChange(row.metadata) })), nextCursor };
}

export async function feedOptions(workspaceId: string) {
  const { where } = await workspaceFeedAccess(workspaceId);
  const [agents, legacyAgents, systems, projects] = await Promise.all([
    db.agent.findMany({
      where: { workspaceId, actions: { some: where } },
      select: { ...actionAgent.select, id: true, connectedByUser: { select: { name: true } } },
      orderBy: { id: "asc" },
    }),
    db.action.groupBy({ where: { AND: [where, { agentId: null }] }, by: ["agentName"] }),
    db.action.groupBy({ where, by: ["system"], orderBy: { system: "asc" } }),
    db.action.groupBy({ where: { ...where, project: { not: null } }, by: ["project"], orderBy: { project: "asc" } }),
  ]);
  const labels = privateAgentLabels(agents.map(agent => ({
    id: agent.id, name: agentDisplayName(agent), person: agent.connectedByUser?.name,
  })));
  return {
    agents: [...new Set([...agents.map(agentDisplayName), ...legacyAgents.map(row => row.agentName)])].sort((a,b) => a.localeCompare(b)),
    agentChoices: [
      ...Array.from(labels, ([id, label]) => ({ id, label })),
      ...legacyAgents.map(row => ({ id: null, label: row.agentName })),
    ].sort((a, b) => a.label.localeCompare(b.label)),
    systems: systems.map(row => row.system),
    projects: projects.flatMap(row => row.project ? [row.project] : []),
  };
}
