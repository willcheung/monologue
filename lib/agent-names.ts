export function agentDisplayName(agent: { name: string; displayName: string | null }) {
  return agent.displayName?.trim() || agent.name;
}

export function normalizeAgentName(name: string) {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
}

export function agentNamesMatch(left: string, right: string) {
  return normalizeAgentName(left) === normalizeAgentName(right);
}

export function platformsCompatible(
  existing: string | null | undefined,
  requested?: string | null,
  unspecified: "any" | "none" = "any",
) {
  if (!requested) return unspecified === "any" || !existing;
  if (!existing) return true;
  return normalizeAgentName(existing) === normalizeAgentName(requested);
}

// Private controls may show a teammate's name. Break any remaining ties in
// stable ID order so the weekly ranking never determines an agent's label.
export function privateAgentLabels(agents: { id: string; name: string; person?: string | null }[]) {
  const groups = new Map<string, string[]>();
  for (const { id, name, person } of agents) {
    const label = person ? `${name} · ${person}` : name;
    const ids = groups.get(label);
    if (ids) ids.push(id);
    else groups.set(label, [id]);
  }
  const labels = new Map<string, string>();
  for (const [label, ids] of groups) {
    ids.sort().forEach((id, index) => labels.set(id, ids.length === 1 ? label : `${label} #${index + 1}`));
  }
  return labels;
}

export const actionAgent = { select: { name: true, displayName: true } } as const;

export function withAgentName<T extends { agentName: string; agent: { name: string; displayName: string | null } | null }>(
  { agent, ...action }: T,
) {
  return { ...action, agentName: agent ? agentDisplayName(agent) : action.agentName };
}
