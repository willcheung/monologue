import "server-only";
import { pageFeedAccess } from "./billing-access";
import { db } from "./db";
import { buildWeeklyLedger, weeklyLedgerBounds } from "./ledger";

export async function getWeeklyLedger(workspaceId: string, now = new Date(), timeZone = "UTC", range = weeklyLedgerBounds(now, timeZone)) {
  const { where } = await pageFeedAccess(workspaceId);
  const actions = await db.action.findMany({
    where: { ...where, status: { in: ["completed", "failed"] }, occurredAt: { gte: range.from, lte: now } },
    select: {
      occurredAt: true,
      status: true,
      category: true,
      system: true,
      agentName: true,
      agent: { select: { id:true, name:true, displayName:true } },
    },
  });

  return buildWeeklyLedger(actions.map((action) => ({
    occurredAt: action.occurredAt,
    status: action.status,
    category: action.category,
    system: action.system,
    agentId: action.agent?.id ?? null,
    agentName: action.agent?.displayName?.trim() || action.agent?.name || action.agentName,
  })), now, timeZone);
}
