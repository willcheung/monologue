import type { ActionFilters } from "./actions";
import { CATEGORIES, STATUSES } from "./constants";

const keys = ["agentId", "agent", "category", "status", "system", "project", "from", "to", "search"] as const;
export const feedStatuses = [...STATUSES, "attention"] as const;

export function feedFilters(params: URLSearchParams): ActionFilters {
  const filters: ActionFilters = {};
  for (const key of keys) {
    const value = params.get(key)?.trim();
    if (!value) continue;
    if (key === "category" && !CATEGORIES.some(category => category === value)) continue;
    if (key === "status" && !feedStatuses.some(status => status === value)) continue;
    // A profile link identifies one agent, even if a stale display name was also supplied.
    if (key === "agent" && filters.agentId) continue;
    filters[key] = value;
  }
  return filters;
}

export function feedQuery(workspaceId: string, filters: ActionFilters = {}) {
  const query = new URLSearchParams({ workspaceId });
  for (const key of keys) {
    const value = filters[key];
    if (value) query.set(key, value);
  }
  return query;
}

export function feedHref(workspaceId: string, filters: ActionFilters = {}) {
  return `/feed?${feedQuery(workspaceId, filters)}`;
}
