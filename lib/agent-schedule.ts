import { z } from "zod";
import { workspaceFeedAccess } from "./billing-access";
import { db } from "./db";
import { isCloudMode } from "./runtime";
import { validTimeZone } from "./zoned-time";
import { requireWorkspaceAccess, WorkspaceError } from "./workspace-access";

export const agentScheduleSchema = z.object({
  expectedEveryHours: z.number().int().min(1).max(24 * 30).nullable(),
  expectedByHour: z.number().int().min(0).max(23).nullable(),
  graceMinutes: z.number().int().min(0).max(24 * 60),
  watchTimeZone: z.string().max(100).nullable(),
  paused: z.boolean().optional(),
}).strict().superRefine((value, ctx) => {
  if (value.watchTimeZone && !validTimeZone(value.watchTimeZone)) {
    ctx.addIssue({ code: "custom", message: "Choose a valid time zone.", path: ["watchTimeZone"] });
  }
  if (value.expectedEveryHours !== 24 && value.expectedByHour != null) {
    ctx.addIssue({ code: "custom", message: "A report-by hour is only used with a daily schedule.", path: ["expectedByHour"] });
  }
});

export const agentWatchSchema = z.object({ paused: z.boolean() }).strict();

export type AgentScheduleInput = z.infer<typeof agentScheduleSchema>;

const scheduleSelect = {
  id: true, expectedEveryHours: true, expectedByHour: true, graceMinutes: true,
  watchTimeZone: true, silencedAt: true, feedEligibleAt: true, deletedAt: true,
} as const;

async function requireScheduleAgent(workspaceId: string, agentId: string, userId: string | null) {
  if (isCloudMode()) {
    if (!userId) throw new WorkspaceError("Sign in to manage this agent's schedule.", 401);
    await requireWorkspaceAccess(db, workspaceId, userId);
  }
  const agent = await db.agent.findFirst({
    where: { id: agentId, workspaceId, deletedAt: null },
    select: scheduleSelect,
  });
  if (!agent) throw new WorkspaceError("Agent not found.", 404);
  const access = await workspaceFeedAccess(workspaceId);
  if (access.accessFor(agent.id, agent.feedEligibleAt !== null) === "locked") {
    throw new WorkspaceError("This agent's feed is locked.", 403);
  }
  return agent;
}

function schedulePayload(agent: {
  id: string; expectedEveryHours: number | null; expectedByHour: number | null;
  graceMinutes: number; watchTimeZone: string | null; silencedAt: Date | null;
}) {
  return {
    id: agent.id,
    expectedEveryHours: agent.expectedEveryHours,
    expectedByHour: agent.expectedByHour,
    graceMinutes: agent.graceMinutes,
    watchTimeZone: agent.watchTimeZone,
    silencedAt: agent.silencedAt?.toISOString() ?? null,
    paused: agent.silencedAt != null,
  };
}

export async function saveAgentSchedule(workspaceId: string, agentId: string, userId: string | null, input: unknown) {
  const parsed = agentScheduleSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError("Choose a valid schedule, grace period, and time zone.");
  await requireScheduleAgent(workspaceId, agentId, userId);
  const paused = parsed.data.paused;
  const watching = parsed.data.expectedEveryHours != null;
  const agent = await db.agent.update({
    where: { id: agentId },
    data: {
      expectedEveryHours: parsed.data.expectedEveryHours,
      expectedByHour: watching && parsed.data.expectedEveryHours === 24 ? parsed.data.expectedByHour : null,
      graceMinutes: parsed.data.graceMinutes,
      watchTimeZone: parsed.data.watchTimeZone,
      silencedAt: !watching ? null : paused === true ? new Date() : paused === false ? null : undefined,
    },
    select: scheduleSelect,
  });
  return schedulePayload(agent);
}

export async function setAgentWatchPaused(workspaceId: string, agentId: string, userId: string | null, input: unknown) {
  const parsed = agentWatchSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError("Choose whether to pause or resume the watch.");
  const current = await requireScheduleAgent(workspaceId, agentId, userId);
  if (current.expectedEveryHours == null) throw new WorkspaceError("Turn on a schedule before pausing the watch.");
  const agent = await db.agent.update({
    where: { id: agentId },
    data: { silencedAt: parsed.data.paused ? (current.silencedAt ?? new Date()) : null },
    select: scheduleSelect,
  });
  return schedulePayload(agent);
}
