import { actionAgent, withAgentName } from "./agent-names";
import type { WorkspaceFeedAccess } from "./billing-access";
import { db } from "./db";
import { isOpenItem } from "./constants";
import { formatAmount } from "./receipt";

export type MorningBriefItem = {
  id: string;
  agentId: string | null;
  agentName: string;
  summary: string;
  status: string;
  attention: string | null;
  triageState: string | null;
  system: string;
  url: string | null;
  occurredAt: string;
  reportedByUser?: { name: string } | null;
};

export type MorningBriefDoneGroup = {
  agentId: string | null;
  agentName: string;
  count: number;
};

export type MorningBrief = {
  since: string;
  timeZone: string;
  needsYou: MorningBriefItem[];
  failed: MorningBriefItem[];
  waiting: MorningBriefItem[];
  done: MorningBriefDoneGroup[];
  doneCount: number;
  reportedAmounts: { currency: string; total: number; label: string }[];
};

const briefSelect = {
  id: true, agentId: true, agentName: true, agent: actionAgent, summary: true, status: true,
  attention: true, triageState: true, system: true, url: true, occurredAt: true, triagedAt: true,
  reportedByUser: { select: { name: true } },
} as const;

export function validTimeZone(value: string | null | undefined) {
  if (!value) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)?.value);
  return { year: read("year"), month: read("month"), day: read("day"), hour: read("hour"), minute: read("minute"), second: read("second") };
}

function instantForZonedLocal(timeZone: string, year: number, month: number, day: number, hour: number) {
  let utc = Date.UTC(year, month - 1, day, hour, 0, 0);
  for (let i = 0; i < 4; i++) {
    const parts = zonedParts(new Date(utc), timeZone);
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    utc += Date.UTC(year, month - 1, day, hour, 0, 0) - asUtc;
  }
  return new Date(utc);
}

// Overnight window starts at 6:00 PM yesterday in the requested time zone.
export function morningBriefSince(now = new Date(), timeZone = "UTC") {
  const zone = validTimeZone(timeZone) ?? "UTC";
  const local = zonedParts(now, zone);
  const yesterday = new Date(Date.UTC(local.year, local.month - 1, local.day - 1));
  return instantForZonedLocal(zone, yesterday.getUTCFullYear(), yesterday.getUTCMonth() + 1, yesterday.getUTCDate(), 18);
}

function briefItem(row: {
  id: string; agentId: string | null; agentName: string; summary: string; status: string;
  attention: string | null; triageState: string | null; system: string; url: string | null;
  occurredAt: Date; reportedByUser?: { name: string } | null;
  agent: { name: string; displayName: string | null } | null;
}): MorningBriefItem {
  const named = withAgentName(row);
  return {
    id: named.id, agentId: named.agentId, agentName: named.agentName, summary: named.summary,
    status: named.status, attention: named.attention, triageState: named.triageState,
    system: named.system, url: named.url, occurredAt: named.occurredAt.toISOString(),
    reportedByUser: named.reportedByUser,
  };
}

export function groupMorningBrief(input: {
  since: Date;
  timeZone: string;
  openAndRecent: Array<Parameters<typeof briefItem>[0] & { triagedAt?: Date | null }>;
  completed: Array<{ agentId: string | null; agentName: string; agent: { name: string; displayName: string | null } | null }>;
  amounts: Array<{ value: number | null; currency: string | null }>;
}): MorningBrief {
  const visible = input.openAndRecent.filter(row => isOpenItem(row) || (row.triageState && row.triagedAt && row.triagedAt >= input.since));
  const needsYou = visible.filter(row => row.status === "pending" && row.attention === "needs_you").map(briefItem);
  const failed = visible.filter(row => row.status === "failed").map(briefItem);
  const waiting = visible.filter(row => row.status === "pending" && row.attention !== "needs_you").map(briefItem);
  const counts = new Map<string, MorningBriefDoneGroup>();
  for (const row of input.completed) {
    const named = withAgentName(row);
    const key = named.agentId ?? `name:${named.agentName}`;
    const current = counts.get(key);
    if (current) current.count += 1;
    else counts.set(key, { agentId: named.agentId, agentName: named.agentName, count: 1 });
  }
  const totals = new Map<string, number>();
  for (const row of input.amounts) {
    if (row.value == null) continue;
    const currency = row.currency && /^[A-Za-z]{3}$/.test(row.currency) ? row.currency.toUpperCase() : "USD";
    totals.set(currency, (totals.get(currency) ?? 0) + row.value);
  }
  return {
    since: input.since.toISOString(),
    timeZone: input.timeZone,
    needsYou, failed, waiting,
    done: [...counts.values()].sort((a, b) => b.count - a.count || a.agentName.localeCompare(b.agentName)),
    doneCount: input.completed.length,
    reportedAmounts: [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, total]) => ({
      currency, total, label: formatAmount(total, currency),
    })),
  };
}

export async function loadMorningBrief(
  workspaceId: string,
  access: WorkspaceFeedAccess,
  options: { now?: Date; timeZone?: string | null } = {},
): Promise<MorningBrief> {
  const now = options.now ?? new Date();
  const timeZone = validTimeZone(options.timeZone) ?? "UTC";
  const since = morningBriefSince(now, timeZone);
  const [openAndRecent, completed, amounts] = await Promise.all([
    db.action.findMany({
      where: { AND: [access.where, { workspaceId }, { OR: [
        { status: { in: ["failed", "pending"] }, triageState: null },
        { triageState: { in: ["resolved", "dismissed"] }, triagedAt: { gte: since } },
      ] }] },
      orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      select: briefSelect,
    }),
    db.action.findMany({
      where: { AND: [access.where, { workspaceId, status: "completed", occurredAt: { gte: since } }] },
      select: { agentId: true, agentName: true, agent: actionAgent },
    }),
    db.action.findMany({
      where: { AND: [access.where, { workspaceId, occurredAt: { gte: since }, value: { not: null } }] },
      select: { value: true, currency: true },
    }),
  ]);
  return groupMorningBrief({ since, timeZone, openAndRecent, completed, amounts });
}

export async function workspaceHasVisibleActivity(access: WorkspaceFeedAccess) {
  return Boolean(await db.action.findFirst({ where: access.where, select: { id: true } }));
}
