export function agentDisplayName(agent: { name: string; displayName: string | null }) {
  return agent.displayName?.trim() || agent.name;
}

export const actionAgent = { select: { name: true, displayName: true } } as const;

export function withAgentName<T extends { agentName: string; agent: { name: string; displayName: string | null } | null }>(
  { agent, ...action }: T,
) {
  return { ...action, agentName: agent ? agentDisplayName(agent) : action.agentName };
}
