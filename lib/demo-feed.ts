import type { Action, Prisma } from "@prisma/client";
import type { MorningBrief, MorningBriefDoneGroup, MorningBriefItem } from "./morning-brief";
import { silenceMessage } from "./silence-watchdog";

// Static sample feed. These records are never stored and must not be loaded from a workspace.
const DAY = "2026-03-18";

type Sample = {
  id: string;
  time: string;
  agentName: string;
  verb: string;
  summary: string;
  category: string;
  status: string;
  system: string;
  project?: string;
  objectType?: string;
  objectName?: string;
  url?: string;
  metadata?: Prisma.JsonObject;
};

function at(time: string) {
  return new Date(`${DAY}T${time}:00.000Z`);
}

function sample(input: Sample): Action {
  const occurredAt = at(input.time);
  return {
    id: input.id,
    agentName: input.agentName,
    agentId: null,
    verb: input.verb,
    summary: input.summary,
    category: input.category,
    status: input.status,
    attention: null,
    triageState: null,
    triagedAt: null,
    triagedById: null,
    resolvedByActionId: null,
    system: input.system,
    objectType: input.objectType ?? null,
    objectName: input.objectName ?? null,
    project: input.project ?? null,
    externalId: null,
    value: null,
    currency: null,
    url: input.url ?? null,
    source: "self_reported",
    metadata: input.metadata ?? null,
    occurredAt,
    createdAt: occurredAt,
    workspaceId: "sample",
    reportedByUserId: null,
    billingLegacyHistory: false,
    reportedByKeyId: null,
  };
}

const samples: Sample[] = [
  { id: "demo-sam-booked", time: "08:05", agentName: "Sam · Scheduler", verb: "Booked", summary: "Booked Thursday's design review.", category: "calendar", status: "completed", system: "Google Calendar", project: "Studio", objectType: "event", objectName: "Design review" },
  { id: "demo-ivy-contract", time: "09:24", agentName: "Ivy · Email assistant", verb: "Sent", summary: "Sent the signed contract to legal.", category: "communication", status: "failed", system: "Gmail", project: "Legal", metadata: { reason: "The mail service rejected the attachment." } },
  { id: "demo-casey-checklist", time: "09:58", agentName: "Casey · Coding agent", verb: "Opened", summary: "Opened the release checklist.", category: "task", status: "completed", system: "Linear", project: "Ledger", objectType: "issue", objectName: "Release checklist" },
  { id: "demo-sam-standup", time: "10:15", agentName: "Sam · Scheduler", verb: "Rescheduled", summary: "Rescheduled the standup.", category: "calendar", status: "completed", system: "Google Calendar", project: "Studio", url: "https://example.com/demo/calendar/standup", metadata: { before: "Tuesday · 9:30 AM", after: "Tuesday · 10:00 AM" } },
  { id: "demo-casey-push", time: "11:02", agentName: "Casey · Coding agent", verb: "Pushed", summary: "Pushed the billing retry fix to main.", category: "code", status: "completed", system: "GitHub", project: "Ledger", url: "https://example.com/demo/github/billing-retry", metadata: { before: "maxRetries = 1", after: "maxRetries = 3" } },
  { id: "demo-ivy-interview", time: "11:46", agentName: "Ivy · Email assistant", verb: "Sent", summary: "Sent the candidate a confirmation for Friday's interview.", category: "communication", status: "completed", system: "Gmail", project: "Hiring", url: "https://example.com/demo/gmail/interview" },
  { id: "demo-casey-review", time: "13:18", agentName: "Casey · Coding agent", verb: "Requested", summary: "Requested review on the empty-state pull request.", category: "code", status: "pending", system: "GitHub", project: "Ledger" },
  { id: "demo-sam-hold", time: "14:05", agentName: "Sam · Scheduler", verb: "Held", summary: "Held the studio for Friday's demo.", category: "calendar", status: "pending", system: "Google Calendar", project: "Studio" },
  { id: "demo-ivy-shipping", time: "15:22", agentName: "Ivy · Email assistant", verb: "Replied", summary: "Replied to the shipping delay with a Friday delivery.", category: "communication", status: "completed", system: "Gmail", project: "Orders", metadata: { before: "Thursday delivery", after: "Friday delivery" } },
  { id: "demo-casey-deploy", time: "16:10", agentName: "Casey · Coding agent", verb: "Deployed", summary: "Deployed the billing retry fix.", category: "deployment", status: "failed", system: "Vercel", project: "Ledger", metadata: { reason: "The build finished, then the health check failed." } },
  { id: "demo-sam-vendor", time: "16:55", agentName: "Sam · Scheduler", verb: "Moved", summary: "Moved the vendor call off the standup.", category: "calendar", status: "failed", system: "Google Calendar", project: "Studio", metadata: { reason: "The calendar kept the call because it still overlaps the standup." } },
  { id: "demo-ivy-followup", time: "17:40", agentName: "Ivy · Email assistant", verb: "Queued", summary: "Queued tomorrow's design-partner follow-up.", category: "communication", status: "pending", system: "Gmail", project: "Partnerships" },
];

export const DEMO_FEED_ACTIONS: readonly Action[] = samples.map(sample).sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime() || b.id.localeCompare(a.id));

const byId = new Map(DEMO_FEED_ACTIONS.map(action => [action.id, action]));

export function demoAction(id: string) {
  return byId.get(id);
}

const DEMO_BRIEF_SINCE = "2026-03-17T18:00:00.000Z";
const DEMO_SILENT_AGENT = {
  agentId: "demo-nightly-backup",
  agentName: "Nightly backup bot",
  lastReportedAt: "2026-03-17T02:10:00.000Z",
} as const;

function demoBriefItem(action: Action): MorningBriefItem {
  return {
    id: action.id,
    agentId: action.agentId,
    agentName: action.agentName,
    summary: action.summary,
    status: action.status,
    attention: action.attention,
    triageState: action.triageState,
    system: action.system,
    url: action.url,
    occurredAt: action.occurredAt.toISOString(),
    reportedByUser: null,
  };
}

// Static sample brief for /demo. Built only from the fixture; never loads a workspace.
export function demoMorningBrief(): MorningBrief {
  const failed = DEMO_FEED_ACTIONS.filter(action => action.status === "failed").map(demoBriefItem);
  const waiting = DEMO_FEED_ACTIONS.filter(action => action.status === "pending" && action.attention !== "needs_you").map(demoBriefItem);
  const needsYou = DEMO_FEED_ACTIONS.filter(action => action.status === "pending" && action.attention === "needs_you").map(demoBriefItem);
  const completed = DEMO_FEED_ACTIONS.filter(action => action.status === "completed");
  const counts = new Map<string, MorningBriefDoneGroup>();
  for (const action of completed) {
    const key = action.agentId ?? `name:${action.agentName}`;
    const current = counts.get(key);
    if (current) current.count += 1;
    else counts.set(key, { agentId: action.agentId, agentName: action.agentName, count: 1 });
  }
  return {
    since: DEMO_BRIEF_SINCE,
    timeZone: "UTC",
    needsYou,
    failed,
    waiting,
    hasntReported: [{
      ...DEMO_SILENT_AGENT,
      message: silenceMessage(DEMO_SILENT_AGENT.agentName, new Date(DEMO_SILENT_AGENT.lastReportedAt), "UTC"),
    }],
    done: [...counts.values()].sort((a, b) => b.count - a.count || a.agentName.localeCompare(b.agentName)),
    doneItems: completed.map(demoBriefItem),
    doneCount: completed.length,
    reportedAmounts: [],
  };
}
