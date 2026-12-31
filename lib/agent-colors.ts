// Chart ink for the weekly segments and their legend swatches.
export const AGENT_COLORS = ["#c34b29", "#486b51", "#4b65a0", "#815131", "#714d96", "#9a6c17", "#28737e"] as const;

export function agentColor(index: number) {
  return AGENT_COLORS[((index % AGENT_COLORS.length) + AGENT_COLORS.length) % AGENT_COLORS.length];
}
