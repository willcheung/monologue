import type { Action, Prisma } from "@prisma/client";

export const timelineFields = {
  id: true, occurredAt: true, agentName: true, reportedByUser: { select: { name: true } },
  summary: true, category: true, status: true, attention: true, triageState: true, system: true, project: true,
  value: true, currency: true, metadata: true, url: true,
} satisfies Prisma.ActionSelect;

export const detailFields = {
  ...timelineFields, verb: true, objectType: true, objectName: true, source: true,
} satisfies Prisma.ActionSelect;

// Only a before/after comparison belongs in the timeline. Keep raw metadata on the receipt.
export function knownChange(metadata: Action["metadata"]) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const { before, after } = metadata;
  return typeof before === "string" && typeof after === "string" ? { before, after } : null;
}
