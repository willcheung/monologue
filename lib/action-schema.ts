import { z } from "zod";
import { ATTENTION_NEEDS_YOU, CATEGORIES, SOURCES, STATUSES } from "./constants";
import { currencyCode, isReceiptLink } from "./receipt";

const optionalTrimmed = z.string().trim().min(1).max(500).optional();

export const actionInputSchema = z.object({
  agentName: z.string().trim().min(1).max(100),
  agentId: optionalTrimmed,
  verb: z.string().trim().min(1).max(80),
  summary: z.string().trim().min(1).max(1000),
  category: z.enum(CATEGORIES),
  status: z.enum(STATUSES),
  attention: z.literal(ATTENTION_NEEDS_YOU).optional(),
  resolvesExternalId: optionalTrimmed,
  system: z.string().trim().min(1).max(100),
  objectType: optionalTrimmed,
  objectName: optionalTrimmed,
  project: optionalTrimmed,
  externalId: optionalTrimmed,
  value: z.number().finite().optional(),
  currency: z.string().trim().regex(currencyCode, "Use a three-letter currency code.").transform(value => value.toUpperCase()).optional(),
  url: z.string().trim().url().max(2048).refine(isReceiptLink, "Use an HTTP or HTTPS link without credentials.").optional(),
  source: z.enum(SOURCES).default("self_reported"),
  metadata: z.record(z.string(), z.unknown()).optional(),
  occurredAt: z.string().datetime({ offset: true }).optional(),
}).strict();

export type ActionInput = z.infer<typeof actionInputSchema>;

function isRestDateBound(value: string) {
  return !Number.isNaN(new Date(value).getTime());
}

export const actionListQuerySchema = z.object({
  category: z.enum(CATEGORIES).optional(),
  status: z.enum(STATUSES).optional(),
  from: z.string().refine(isRestDateBound, "Use YYYY-MM-DD or an ISO timestamp with a timezone.").optional(),
  to: z.string().refine(isRestDateBound, "Use YYYY-MM-DD or an ISO timestamp with a timezone.").optional(),
});

export type ActionListQuery = z.infer<typeof actionListQuerySchema>;

export function attributeSelfReportedAction(input: ActionInput, agent: { id: string; name: string }): ActionInput {
  return { ...input, agentId: agent.id, agentName: agent.name, source: "self_reported" };
}
