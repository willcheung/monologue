import { workspaceFeedAccess } from "./billing-access";
import { agentDisplayName, actionAgent, withAgentName } from "./agent-names";
import { z } from "zod";
import { buildActionWhere, type ActionFilters } from "./actions";
import { db } from "./db";

export const feedFilterKeys = ["agentId", "agent", "category", "status", "system", "project", "from", "to", "search"] as const;

export function feedFilters(params: URLSearchParams): ActionFilters {
  return Object.fromEntries(feedFilterKeys.flatMap(key => {
    const value = params.get(key);
    return value ? [[key, value]] : [];
  }));
}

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

export async function listFeedPage(workspaceId: string, filters: ActionFilters, cursor?: z.infer<typeof cursorSchema>) {
  const access = await workspaceFeedAccess(workspaceId);
  const where = { AND: [access.where, buildActionWhere(filters, workspaceId)] };
  if (cursor) {
    const { occurredAt, createdAt, id } = cursor;
    // The leading timestamp range lets SQLite seek directly into the timeline index.
    where.AND.push({
      occurredAt: { lte: occurredAt },
      OR: [
        { occurredAt: { lt: occurredAt } },
        { occurredAt, createdAt: { lt: createdAt } },
        { occurredAt, createdAt, id: { lt: id } },
      ],
    });
  }
  const rows = await db.action.findMany({
    where,
    orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take: pageSize + 1,
    select: {
      id: true, occurredAt: true, createdAt: true, agentName: true, agent: actionAgent, reportedByUser: { select: { name: true } },
      summary: true, category: true, status: true, system: true, project: true, value: true, currency: true, metadata: true,
    },
  });
  const actions = rows.slice(0, pageSize);
  const last = actions.at(-1);
  const nextCursor = rows.length > pageSize && last
    ? Buffer.from(JSON.stringify({ occurredAt: last.occurredAt, createdAt: last.createdAt, id: last.id })).toString("base64url")
    : null;
  return { actions: actions.map(withAgentName), nextCursor };
}

export async function feedOptions(workspaceId: string) {
  const { where } = await workspaceFeedAccess(workspaceId);
  const [agents, legacyAgents, systems, projects] = await Promise.all([
    db.agent.findMany({ where: { workspaceId, actions: { some: where } }, select: actionAgent.select }),
    db.action.groupBy({ where: { AND: [where, { agentId: null }] }, by: ["agentName"] }),
    db.action.groupBy({ where, by: ["system"], orderBy: { system: "asc" } }),
    db.action.groupBy({ where: { ...where, project: { not: null } }, by: ["project"], orderBy: { project: "asc" } }),
  ]);
  return {
    agents: [...new Set([...agents.map(agentDisplayName), ...legacyAgents.map(row => row.agentName)])].sort((a,b) => a.localeCompare(b)),
    systems: systems.map(row => row.system),
    projects: projects.flatMap(row => row.project ? [row.project] : []),
  };
}
