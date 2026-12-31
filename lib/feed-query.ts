import type { ActionFilters } from "./actions";
import type { MorningBriefDoneGroup } from "./morning-brief";
import { CATEGORIES, STATUSES } from "./constants";

export type FeedFilters = Omit<ActionFilters, "open"> & { grokBotName?: string };

const keys = ["agentId", "agent", "grokBotName", "category", "status", "system", "project", "from", "to", "search"] as const;
export const feedStatuses = [...STATUSES, "attention"] as const;

export function feedFilters(params: URLSearchParams): FeedFilters {
  const filters: FeedFilters = {};
  for (const key of keys) {
    const value = params.get(key)?.trim();
    if (key === "grokBotName") {
      // An empty name selects reports without a sub-bot name on this identity.
      if (value !== undefined && value.length <= 100 && (filters.agentId || filters.agent)) filters[key] = value;
      continue;
    }
    if (!value) continue;
    if (key === "category" && !CATEGORIES.some(category => category === value)) continue;
    if (key === "status" && !feedStatuses.some(status => status === value)) continue;
    // A profile link identifies one agent, even if a stale display name was also supplied.
    if (key === "agent" && filters.agentId) continue;
    filters[key] = value;
  }
  return filters;
}

export function feedQuery(workspaceId: string, filters: FeedFilters = {}) {
  const query = new URLSearchParams({ workspaceId });
  for (const key of keys) {
    const value = filters[key];
    if (value || (key === "grokBotName" && value === "")) query.set(key, value);
  }
  return query;
}

export function feedHref(workspaceId: string, filters: FeedFilters = {}) {
  return `/feed?${feedQuery(workspaceId, filters)}`;
}

export function doneGroupFilters(group: MorningBriefDoneGroup, since: string) {
  return {
    ...(group.agentId ? { agentId: group.agentId } : { agent: group.reportedAgentName ?? group.agentName }),
    ...(group.grokBotName !== undefined && { grokBotName: group.grokBotName }),
    status: "completed",
    from: since,
  };
}
