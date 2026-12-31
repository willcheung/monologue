import type { PrismaClient } from "@prisma/client";
import { unstable_cache } from "next/cache";
import { db } from "./db";
import { PULSE_CACHE_SECONDS, emptyPulseSnapshot, pulseSnapshotFromFacts, type PulseActionFact, type PulseSnapshot } from "./pulse";

export const PULSE_ACTION_GROUP_BY = ["category", "status", "agentId", "system", "objectType"] as const;
export const PULSE_AGENT_SELECT = { id: true, platform: true } as const;

export async function loadPulseFacts(client: PrismaClient = db): Promise<PulseActionFact[]> {
  const [groups, agents] = await Promise.all([
    client.action.groupBy({ by: [...PULSE_ACTION_GROUP_BY], _count: { _all: true } }),
    client.agent.findMany({ select: PULSE_AGENT_SELECT }),
  ]);
  const platforms = new Map(agents.map(agent => [agent.id, agent.platform]));
  return groups.map(group => ({
    category: group.category,
    status: group.status,
    system: group.system,
    objectType: group.objectType,
    platform: group.agentId ? platforms.get(group.agentId) ?? null : null,
    count: group._count._all,
  }));
}

export async function loadPulseSnapshot(client: PrismaClient = db): Promise<PulseSnapshot> {
  try {
    return pulseSnapshotFromFacts(await loadPulseFacts(client));
  } catch {
    return emptyPulseSnapshot();
  }
}

export const getPulseSnapshot = unstable_cache(
  async () => loadPulseSnapshot(),
  ["monologue-pulse-live-v4"],
  { revalidate: PULSE_CACHE_SECONDS, tags: ["pulse"] },
);
