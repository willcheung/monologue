import { z } from "zod";
import { db } from "./db";
import { isCloudMode } from "./runtime";
import { requireWorkspaceAccess, WorkspaceError } from "./workspace-access";
export const reportSettingsSchema = z.object({
  emailEnabled: z.boolean(), slackEnabled: z.boolean(), slackChannel: z.string().trim().max(80).nullable(),
  hour: z.number().int().min(0).max(23),
  timeZone: z.string().max(100).refine(value => { try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; } }),
}).strict().refine(value => !value.slackEnabled || Boolean(value.slackChannel), { message: "Choose a Slack channel." });

// New personal and shared workspaces start with the morning email on at 9:00 AM Eastern.
export const newWorkspaceReportSettings = {
  emailEnabled: true, slackEnabled: false, slackChannel: null, hour: 9, timeZone: "America/New_York",
} as const;

// Existing workspaces that never saved settings keep the previous off state and Pacific fallback.
export const unsavedReportSettings = { ...newWorkspaceReportSettings, emailEnabled: false, timeZone: "America/Los_Angeles" };
export async function saveReportSettings(workspaceId: string, userId: string | null, input: unknown) {
  const parsed = reportSettingsSchema.safeParse(input);
  if (!parsed.success) throw new WorkspaceError("Choose a valid time, timezone, and destination.");
  return db.$transaction(async tx => {
    if (isCloudMode()) {
      if (!userId) throw new WorkspaceError("Sign in to manage reports.", 401);
      await requireWorkspaceAccess(tx, workspaceId, userId, true);
    }
    return tx.workspaceReportSettings.upsert({ where: { workspaceId }, update: parsed.data, create: { workspaceId, ...parsed.data } });
  });
}
