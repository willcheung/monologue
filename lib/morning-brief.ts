import type { Prisma } from "@prisma/client";
import { actionAgent, actionAgentWithBotIdentity, agentDisplayName, privateAgentLabels, sharedGrokBotName, withAgentName } from "./agent-names";
import type { WorkspaceFeedAccess } from "./billing-access";
import { db } from "./db";
import { isOpenItem } from "./constants";
import { currencyCode, formatAmount } from "./receipt";
import { isAgentOverdue, silenceMessage, watchTimeZone } from "./silence-watchdog";
import { instantForZonedLocal, validTimeZone, zonedParts } from "./zoned-time";

export { validTimeZone };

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
  label?: string;
  grokBotName?: string;
  reportedAgentName?: string;
};

export type MorningBriefSilence = {
  agentId: string;
  agentName: string;
  lastReportedAt: string | null;
  message: string;
};

export type MorningBrief = {
  since: string;
  timeZone: string;
  needsYou: MorningBriefItem[];
  failed: MorningBriefItem[];
  waiting: MorningBriefItem[];
  hasntReported: MorningBriefSilence[];
  done: MorningBriefDoneGroup[];
  doneItems: MorningBriefItem[];
  doneCount: number;
  reportedAmounts: { currency: string; total: number; label: string }[];
};

const briefSelect = {
  id: true, agentId: true, agentName: true, agent: actionAgent, summary: true, status: true,
  attention: true, triageState: true, system: true, url: true, occurredAt: true,
  reportedByUser: { select: { name: true } },
} as const;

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
  agent: { name: string; displayName: string | null; grokBotIdentity?: string | null } | null;
  metadata?: Prisma.JsonValue;
}): MorningBriefItem {
  const named = withAgentName(row);
  return {
    id: named.id, agentId: named.agentId, agentName: named.agentName, summary: named.summary,
    status: named.status, attention: named.attention, triageState: named.triageState,
    system: named.system, url: named.url, occurredAt: named.occurredAt.toISOString(),
    reportedByUser: named.reportedByUser,
  };
}

export function isOpenBriefItem(item: Pick<MorningBriefItem, "triageState">) {
  return item.triageState !== "resolved" && item.triageState !== "dismissed";
}

export function isOvernightBriefItem(item: Pick<MorningBriefItem, "occurredAt">, since: string | Date) {
  return new Date(item.occurredAt).getTime() >= new Date(since).getTime();
}

export function splitOpenBriefItems(items: MorningBriefItem[], since: string | Date) {
  const open = items.filter(isOpenBriefItem);
  return {
    overnight: open.filter(item => isOvernightBriefItem(item, since)),
    older: open.filter(item => !isOvernightBriefItem(item, since)),
  };
}

export function groupMorningBrief(input: {
  since: Date;
  timeZone: string;
  openItems: Array<Parameters<typeof briefItem>[0]>;
  completed: Array<Parameters<typeof briefItem>[0]>;
  amounts: Array<{ value: number | null; currency: string | null }>;
}): MorningBrief {
  const visible = input.openItems.filter(isOpenItem);
  const needsYou = visible.filter(row => row.status === "pending" && row.attention === "needs_you").map(briefItem);
  const failed = visible.filter(row => row.status === "failed").map(briefItem);
  const waiting = visible.filter(row => row.status === "pending" && row.attention !== "needs_you").map(briefItem);
  const doneItems = input.completed.map(briefItem).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id));
  const counts = new Map<string, MorningBriefDoneGroup>();
  const reporters = new Map<string, string>();
  const groupsPerName = new Map<string, number>();
  const sharedAgentIds = new Set<string>();
  for (const row of input.completed) {
    const named = withAgentName(row);
    const grokBotName = sharedGrokBotName(row);
    if (grokBotName && named.agentId) sharedAgentIds.add(named.agentId);
    const key = JSON.stringify([named.agentId, named.agentId ? null : named.agentName, grokBotName]);
    const current = counts.get(key);
    if (current) current.count += 1;
    else {
      const agentName = grokBotName || named.agentName;
      counts.set(key, {
        agentId: named.agentId, agentName, count: 1,
        ...(grokBotName && { grokBotName }),
        ...(!named.agentId && grokBotName && { reportedAgentName: named.agentName }),
      });
      groupsPerName.set(agentName, (groupsPerName.get(agentName) ?? 0) + 1);
      if (named.reportedByUser?.name) reporters.set(key, named.reportedByUser.name);
    }
  }
  const labels = privateAgentLabels([...counts].map(([id, group]) => ({
    id, name: group.agentName,
    person: (groupsPerName.get(group.agentName) ?? 0) > 1 ? reporters.get(id) : undefined,
  })));
  for (const [key, group] of counts) {
    const label = labels.get(key);
    if (label && label !== group.agentName) group.label = label;
    if (group.grokBotName === undefined && (!group.agentId || sharedAgentIds.has(group.agentId))) group.grokBotName = "";
  }
  const totals = new Map<string, number>();
  for (const row of input.amounts) {
    const code = row.currency?.trim();
    if (row.value == null || !code || !currencyCode.test(code)) continue;
    const currency = code.toUpperCase();
    totals.set(currency, (totals.get(currency) ?? 0) + row.value);
  }
  return {
    since: input.since.toISOString(),
    timeZone: input.timeZone,
    needsYou, failed, waiting,
    hasntReported: [],
    done: [...counts.values()].sort((a, b) => b.count - a.count || (a.label ?? a.agentName).localeCompare(b.label ?? b.agentName)),
    doneItems,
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
  const [openItems, completed, amounts] = await Promise.all([
    db.action.findMany({
      where: { AND: [access.where, { workspaceId, status: { in: ["failed", "pending"] }, triageState: null }] },
      orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      select: briefSelect,
    }),
    db.action.findMany({
      where: { AND: [access.where, { workspaceId, status: "completed", occurredAt: { gte: since } }] },
      orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      select: { ...briefSelect, agent: actionAgentWithBotIdentity, metadata: true },
    }),
    db.action.findMany({
      where: { AND: [access.where, { workspaceId, occurredAt: { gte: since }, value: { not: null } }] },
      select: { value: true, currency: true },
    }),
  ]);
  const brief = groupMorningBrief({ since, timeZone, openItems, completed, amounts });
  brief.hasntReported = await loadOverdueWatchedAgents(workspaceId, access, { now });
  return brief;
}

export async function workspaceWatchTimeZone(workspaceId: string) {
  const settings = await db.workspaceReportSettings.findUnique({
    where: { workspaceId }, select: { timeZone: true },
  });
  return validTimeZone(settings?.timeZone) ?? "UTC";
}

export async function loadOverdueWatchedAgents(
  workspaceId: string,
  access: WorkspaceFeedAccess,
  options: { now?: Date; workspaceTimeZone?: string | null } = {},
): Promise<MorningBriefSilence[]> {
  const now = options.now ?? new Date();
  const workspaceTimeZone = validTimeZone(options.workspaceTimeZone) ?? await workspaceWatchTimeZone(workspaceId);
  const agents = await db.agent.findMany({
    where: { workspaceId, deletedAt: null, expectedEveryHours: { not: null }, silencedAt: null },
    select: {
      id: true, name: true, displayName: true, expectedEveryHours: true, expectedByHour: true,
      graceMinutes: true, watchTimeZone: true, silencedAt: true, createdAt: true, feedEligibleAt: true,
    },
  });
  const watched = agents.filter(agent => access.accessFor(agent.id, agent.feedEligibleAt !== null) !== "locked");
  if (watched.length === 0) return [];
  const latest = await db.action.groupBy({
    by: ["agentId"],
    where: { workspaceId, agentId: { in: watched.map(agent => agent.id) } },
    _max: { occurredAt: true },
  });
  const lastByAgent = new Map(latest.map(row => [row.agentId, row._max.occurredAt]));
  return watched.flatMap(agent => {
    const lastReportedAt = lastByAgent.get(agent.id) ?? null;
    if (!isAgentOverdue({
      agent, lastReportedAt, now, workspaceTimeZone,
      billingLocked: access.accessFor(agent.id, agent.feedEligibleAt !== null) === "locked",
    })) return [];
    const agentName = agentDisplayName(agent);
    const zone = watchTimeZone(agent, workspaceTimeZone);
    return [{
      agentId: agent.id,
      agentName,
      lastReportedAt: lastReportedAt?.toISOString() ?? null,
      message: silenceMessage(agentName, lastReportedAt, zone),
    }];
  }).sort((a, b) => a.agentName.localeCompare(b.agentName));
}

export function morningBriefOpenCount(brief: MorningBrief) {
  const open = (items: MorningBriefItem[]) => items.filter(isOpenBriefItem).length;
  return open(brief.needsYou) + open(brief.failed) + open(brief.waiting);
}

export function morningBriefOvernightOpenCount(brief: MorningBrief) {
  return splitOpenBriefItems(brief.needsYou, brief.since).overnight.length
    + splitOpenBriefItems(brief.failed, brief.since).overnight.length
    + splitOpenBriefItems(brief.waiting, brief.since).overnight.length;
}

export function morningBriefOlderOpenCount(brief: MorningBrief) {
  return splitOpenBriefItems(brief.needsYou, brief.since).older.length
    + splitOpenBriefItems(brief.failed, brief.since).older.length
    + splitOpenBriefItems(brief.waiting, brief.since).older.length;
}

// Quiet means no overnight completions, no open items (including older untriaged
// backlog), and no silence alerts. Older backlog still sends so the email can
// name it separately from overnight activity instead of looking like a quiet day.
export function isQuietMorningBrief(brief: MorningBrief) {
  return brief.doneCount === 0 && morningBriefOpenCount(brief) === 0 && brief.hasntReported.length === 0;
}

export async function workspaceHasVisibleActivity(access: WorkspaceFeedAccess) {
  return Boolean(await db.action.findFirst({ where: access.where, select: { id: true } }));
}
