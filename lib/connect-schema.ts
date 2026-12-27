import { z } from "zod";

export const CONNECTION_LIFETIME_SECONDS = 10 * 60;
export const CONNECTION_POLL_INTERVAL_SECONDS = 2;

export const connectionRequestSchema = z.object({
  agentName: z.string().trim().min(1).max(80),
  platform: z.string().trim().min(1).max(80).optional(),
  skillVersion: z.string().trim().min(1).max(40).optional(),
}).strict();

export const connectionPollSchema = z.object({
  requestId: z.string().min(1),
  deviceCode: z.string().min(32).max(128),
}).strict();
