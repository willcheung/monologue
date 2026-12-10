import type { Prisma } from "@prisma/client";

export async function activateAgentFeed(
  database: Pick<Prisma.TransactionClient, "agent">,
  workspaceId: string,
  agentId: string | null | undefined,
  timestamp = new Date(),
) {
  if (!agentId) return;
  await database.agent.updateMany({
    where: { id: agentId, workspaceId, feedEligibleAt: null, deletedAt: null },
    data: { feedEligibleAt: timestamp },
  });
}
