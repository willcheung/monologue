import { instantForZonedLocal, resolveWatchTimeZone, validTimeZone, zonedParts } from "./zoned-time";

export type SilenceWatchAgent = {
  expectedEveryHours: number | null;
  expectedByHour: number | null;
  graceMinutes: number;
  watchTimeZone: string | null;
  silencedAt: Date | null;
  createdAt: Date;
};

export type SilenceWatchInput = {
  agent: SilenceWatchAgent;
  lastReportedAt: Date | null;
  now?: Date;
  workspaceTimeZone?: string | null;
  billingLocked?: boolean;
};

const MINUTE = 60_000;

export function watchTimeZone(agent: Pick<SilenceWatchAgent, "watchTimeZone">, workspaceTimeZone?: string | null) {
  return resolveWatchTimeZone(agent.watchTimeZone, workspaceTimeZone);
}

export function mostRecentDailyDeadline(now: Date, timeZone: string, expectedByHour: number) {
  const zone = validTimeZone(timeZone) ?? "UTC";
  const local = zonedParts(now, zone);
  const today = instantForZonedLocal(zone, local.year, local.month, local.day, expectedByHour);
  if (today.getTime() <= now.getTime()) return today;
  const yesterday = new Date(Date.UTC(local.year, local.month - 1, local.day - 1));
  return instantForZonedLocal(zone, yesterday.getUTCFullYear(), yesterday.getUTCMonth() + 1, yesterday.getUTCDate(), expectedByHour);
}

export function silenceBaseline(lastReportedAt: Date | null, createdAt: Date) {
  return lastReportedAt ?? createdAt;
}

export function isWatchEnabled(agent: Pick<SilenceWatchAgent, "expectedEveryHours" | "silencedAt">) {
  return agent.expectedEveryHours != null && agent.expectedEveryHours > 0 && agent.silencedAt == null;
}

export function overdueDeadline(agent: SilenceWatchAgent, now: Date, workspaceTimeZone?: string | null) {
  if (agent.expectedEveryHours == null || agent.expectedEveryHours <= 0) return null;
  const graceMs = Math.max(0, agent.graceMinutes) * MINUTE;
  if (agent.expectedEveryHours === 24 && agent.expectedByHour != null) {
    const deadline = mostRecentDailyDeadline(now, watchTimeZone(agent, workspaceTimeZone), agent.expectedByHour);
    return new Date(deadline.getTime() + graceMs);
  }
  return new Date(now.getTime() - (agent.expectedEveryHours * 60 + Math.max(0, agent.graceMinutes)) * MINUTE);
}

export function isAgentOverdue({ agent, lastReportedAt, now = new Date(), workspaceTimeZone, billingLocked = false }: SilenceWatchInput) {
  if (billingLocked || !isWatchEnabled(agent) || agent.expectedEveryHours == null) return false;
  const baseline = silenceBaseline(lastReportedAt, agent.createdAt).getTime();
  const graceMs = Math.max(0, agent.graceMinutes) * MINUTE;
  if (agent.expectedEveryHours === 24 && agent.expectedByHour != null) {
    const deadline = mostRecentDailyDeadline(now, watchTimeZone(agent, workspaceTimeZone), agent.expectedByHour);
    if (now.getTime() < deadline.getTime() + graceMs) return false;
    return baseline < deadline.getTime();
  }
  const cutoff = overdueDeadline(agent, now, workspaceTimeZone);
  return Boolean(cutoff && baseline < cutoff.getTime());
}

function zoneLabel(timeZone: string, date: Date) {
  if (timeZone === "America/Los_Angeles" || timeZone === "America/Vancouver") return "PT";
  if (timeZone === "America/Denver") return "MT";
  if (timeZone === "America/Chicago") return "CT";
  if (timeZone === "America/New_York" || timeZone === "America/Toronto") return "ET";
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
    .formatToParts(date).find(part => part.type === "timeZoneName")?.value;
  return name || timeZone;
}

export function formatSilenceSince(date: Date, timeZone: string) {
  const zone = validTimeZone(timeZone) ?? "UTC";
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: zone }).format(date);
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric", minute: "2-digit", hour12: true, timeZone: zone,
  }).format(date).replace(" ", "").toLowerCase();
  return `${weekday} ${time} ${zoneLabel(zone, date)}`;
}

export function silenceMessage(agentName: string, lastReportedAt: Date | null, timeZone: string) {
  if (!lastReportedAt) return `${agentName} hasn't reported yet`;
  return `${agentName} hasn't reported since ${formatSilenceSince(lastReportedAt, timeZone)}`;
}
