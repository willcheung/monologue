import { workspaceFeedAccess } from "./billing-access";
import { db } from "./db";
import { isQuietMorningBrief, loadMorningBrief, validTimeZone } from "./morning-brief";
import { sendMorningBriefEmail } from "./morning-email";
import { zonedHour, zonedParts } from "./zoned-time";

const DEDUPE_MS = 20 * 60 * 60 * 1000;

export function morningBriefOrigin(environment: NodeJS.ProcessEnv = process.env) {
  const raw = environment.MONOLOGUE_URL || environment.BETTER_AUTH_URL || "http://localhost:3000";
  try {
    return new URL(raw).origin;
  } catch {
    return "http://localhost:3000";
  }
}

export function shouldSendMorningEmail(settings: {
  emailEnabled: boolean;
  hour: number;
  timeZone: string;
  lastSentAt: Date | null;
}, now: Date) {
  if (!settings.emailEnabled) return false;
  const timeZone = validTimeZone(settings.timeZone) ?? "UTC";
  if (zonedHour(now, timeZone) !== settings.hour) return false;
  if (settings.lastSentAt && now.getTime() - settings.lastSentAt.getTime() < DEDUPE_MS) return false;
  return true;
}

function localDateStamp(now: Date, timeZone: string) {
  const parts = zonedParts(now, validTimeZone(timeZone) ?? "UTC");
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export async function runMorningBriefCron(now = new Date(), origin = morningBriefOrigin()) {
  const settingsRows = await db.workspaceReportSettings.findMany({
    where: { emailEnabled: true },
    include: {
      workspace: {
        select: {
          id: true, name: true, kind: true, ownerId: true,
          owner: { select: { email: true } },
        },
      },
    },
  });

  const results: Array<{ workspaceId: string; status: string }> = [];
  for (const settings of settingsRows) {
    const workspaceId = settings.workspaceId;
    try {
      if (!shouldSendMorningEmail(settings, now)) {
        results.push({ workspaceId, status: "skipped" });
        continue;
      }
      const recipient = settings.workspace.owner?.email;
      if (!recipient) {
        results.push({ workspaceId, status: "no_recipient" });
        continue;
      }
      const access = await workspaceFeedAccess(workspaceId);
      const brief = await loadMorningBrief(workspaceId, access, { now, timeZone: settings.timeZone });
      // Skip only when nothing overnight happened, no watched agent is overdue,
      // and there is no older untriaged open backlog. Older-only mornings still
      // send so the subject can say the items are older open, not overnight.
      if (isQuietMorningBrief(brief)) {
        results.push({ workspaceId, status: "quiet" });
        continue;
      }
      const sent = await sendMorningBriefEmail({
        workspaceId,
        to: recipient,
        workspaceName: settings.workspace.kind === "personal" ? "Personal" : settings.workspace.name,
        origin,
        brief,
        localDate: localDateStamp(now, settings.timeZone),
      });
      if (sent !== "sent") {
        results.push({ workspaceId, status: sent });
        continue;
      }
      await db.workspaceReportSettings.update({
        where: { workspaceId },
        data: { lastSentAt: now },
      });
      results.push({ workspaceId, status: "sent" });
    } catch (error) {
      console.error("Morning brief failed for workspace", workspaceId, error);
      results.push({ workspaceId, status: "error" });
    }
  }
  return { ranAt: now.toISOString(), results };
}
