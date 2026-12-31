import "server-only";
import { isWorkspaceDev } from "./runtime";
import type { MorningBrief, MorningBriefDoneGroup, MorningBriefItem, MorningBriefSilence } from "./morning-brief";
import {
  morningBriefOlderOpenCount,
  morningBriefOpenCount,
  splitOpenBriefItems,
} from "./morning-brief";
import { validTimeZone, zonedParts } from "./zoned-time";

export type MorningEmailStatus = "sent" | "not_configured" | "unconfirmed";

const ITEM_CAP = 5;
const DONE_HIGHLIGHT_CAP = 5;
const SUMMARY_LIMIT = 120;
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
const cleanLabel = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 160);

export function morningEmailConfigured(environment: NodeJS.ProcessEnv = process.env) {
  return Boolean(environment.RESEND_API_KEY && environment.MONOLOGUE_EMAIL_FROM) && !isWorkspaceDev();
}

function digestUrl(origin: string, path: string, workspaceId: string, extra: Record<string, string> = {}) {
  const url = new URL(path, origin);
  url.searchParams.set("workspaceId", workspaceId);
  url.searchParams.set("ref", "digest");
  for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value);
  return url.toString();
}

function countLabel(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function oneLineSummary(value: string, limit = SUMMARY_LIMIT) {
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, Math.max(0, limit - 1)).trimEnd()}…`;
}

export function formatBriefWhen(iso: string, timeZone: string, now = new Date()) {
  const date = new Date(iso);
  if (!Number.isFinite(+date)) return "";
  const zone = validTimeZone(timeZone) ?? "UTC";
  const item = zonedParts(date, zone);
  const today = zonedParts(now, zone);
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric", minute: "2-digit", hour12: true, timeZone: zone,
  }).format(date);
  if (item.year === today.year && item.month === today.month && item.day === today.day) return time;
  const yesterday = new Date(Date.UTC(today.year, today.month - 1, today.day - 1));
  if (item.year === yesterday.getUTCFullYear() && item.month === yesterday.getUTCMonth() + 1 && item.day === yesterday.getUTCDate()) {
    return `Yesterday ${time}`;
  }
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: zone }).format(date);
  return `${day}, ${time}`;
}

function olderOpenParts(brief: MorningBrief) {
  const needs = splitOpenBriefItems(brief.needsYou, brief.since).older.length;
  const failed = splitOpenBriefItems(brief.failed, brief.since).older.length;
  const waiting = splitOpenBriefItems(brief.waiting, brief.since).older.length;
  return [
    needs > 0 ? countLabel(needs, "needs you", "needs you") : null,
    failed > 0 ? countLabel(failed, "failed", "failed") : null,
    waiting > 0 ? countLabel(waiting, "waiting", "waiting") : null,
  ].filter(Boolean) as string[];
}

export function morningBriefSubject(brief: MorningBrief) {
  const needs = splitOpenBriefItems(brief.needsYou, brief.since).overnight.length;
  const failed = splitOpenBriefItems(brief.failed, brief.since).overnight.length;
  const waiting = splitOpenBriefItems(brief.waiting, brief.since).overnight.length;
  const overnight = [
    needs > 0 ? `${needs} needs you` : null,
    brief.hasntReported.length > 0 ? `${brief.hasntReported.length} hasn't reported` : null,
    failed > 0 ? `${failed} failed overnight` : null,
    brief.doneCount > 0 ? `${brief.doneCount} done overnight` : null,
    waiting > 0 ? `${waiting} waiting overnight` : null,
  ].filter(Boolean);
  const olderCount = morningBriefOlderOpenCount(brief);
  const older = olderCount > 0 ? `${olderCount} older open` : null;
  if (overnight.length && older) return `${overnight.join(", ")} · ${older}`;
  return overnight.join(", ") || older || "Morning brief";
}

function itemDetail(item: MorningBriefItem, timeZone: string, now: Date) {
  return [item.system, formatBriefWhen(item.occurredAt, timeZone, now)].filter(Boolean).join(" · ");
}

function itemMeta(item: MorningBriefItem, timeZone: string, now: Date) {
  return [item.agentName, itemDetail(item, timeZone, now)].filter(Boolean).join(" · ");
}

function silenceMeta(item: MorningBriefSilence) {
  return item.agentName;
}

function overnightAgentKey(item: Pick<MorningBriefItem, "agentId" | "agentName">) {
  return item.agentId ?? `name:${item.agentName}`;
}

function newestFirst(items: MorningBriefItem[]) {
  return [...items].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id));
}

// Pick a short, representative teaser of overnight completions. When several
// agents reported, take turns so one noisy agent cannot hide the others, then
// show the chosen items newest-first.
export function selectOvernightHighlights(items: MorningBriefItem[], cap = DONE_HIGHLIGHT_CAP) {
  const ordered = newestFirst(items);
  if (ordered.length <= cap) return ordered;
  const groups = new Map<string, MorningBriefItem[]>();
  const agentOrder: string[] = [];
  for (const item of ordered) {
    const key = overnightAgentKey(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else {
      groups.set(key, [item]);
      agentOrder.push(key);
    }
  }
  const picked: MorningBriefItem[] = [];
  for (let round = 0; picked.length < cap; round += 1) {
    let added = false;
    for (const key of agentOrder) {
      const item = groups.get(key)?.[round];
      if (!item) continue;
      picked.push(item);
      added = true;
      if (picked.length >= cap) break;
    }
    if (!added) break;
  }
  return newestFirst(picked);
}

export function buildMorningBriefEmail(input: {
  workspaceId: string;
  workspaceName: string;
  origin: string;
  brief: MorningBrief;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const workspace = cleanLabel(input.workspaceName) || "your workspace";
  const feedUrl = digestUrl(input.origin, "/feed", input.workspaceId);
  const openUrl = digestUrl(input.origin, "/feed", input.workspaceId, { status: "attention" });
  const settingsUrl = digestUrl(input.origin, "/settings/reports", input.workspaceId);
  const subject = morningBriefSubject(input.brief);
  const overnightNeeds = splitOpenBriefItems(input.brief.needsYou, input.brief.since).overnight;
  const overnightFailed = splitOpenBriefItems(input.brief.failed, input.brief.since).overnight;
  const overnightWaiting = splitOpenBriefItems(input.brief.waiting, input.brief.since).overnight;
  const olderParts = olderOpenParts(input.brief);
  const olderCount = morningBriefOlderOpenCount(input.brief);
  const doneItems = input.brief.doneItems ?? [];
  const doneHighlights = selectOvernightHighlights(doneItems);
  const doneOverflow = Math.max(0, input.brief.doneCount - doneHighlights.length);

  const actionUrl = (id: string) => digestUrl(input.origin, "/feed", input.workspaceId, { action: id });
  const overflowUrl = (extra: Record<string, string>) => digestUrl(input.origin, "/feed", input.workspaceId, extra);
  const doneOverflowUrl = overflowUrl({ status: "completed", from: input.brief.since });
  const doneGroupUrl = (group: MorningBriefDoneGroup) => digestUrl(input.origin, "/feed", input.workspaceId, {
    ...(group.agentId ? { agentId: group.agentId } : { agent: group.agentName }),
    status: "completed",
    from: input.brief.since,
  });
  const doneOverflowLabel = (count: number) => `View ${count} more in feed`;

  const textItem = (meta: string, summary: string, url: string) => `- ${meta}\n  ${oneLineSummary(summary)}\n  ${url}`;
  const textSection = (title: string, rows: string[], overflow?: { count: number; url: string; label?: string }) => {
    if (!rows.length) return null;
    const extra = overflow && overflow.count > 0
      ? `\n${overflow.label ?? `+ ${overflow.count} more in feed`}\n  ${overflow.url}`
      : "";
    return `${title}\n${rows.join("\n")}${extra}`;
  };

  const capped = <T,>(items: T[]) => ({ shown: items.slice(0, ITEM_CAP), extra: Math.max(0, items.length - ITEM_CAP) });
  const needsShown = capped(overnightNeeds);
  const failedShown = capped(overnightFailed);
  const waitingShown = capped(overnightWaiting);
  const silenceShown = capped(input.brief.hasntReported);

  const textSections = [
    `${workspace} morning brief`,
    subject,
    textSection("Needs you", needsShown.shown.map(item => textItem(itemMeta(item, input.brief.timeZone, now), item.summary, actionUrl(item.id))), {
      count: needsShown.extra, url: overflowUrl({ status: "attention" }),
    }),
    textSection("Hasn't reported", silenceShown.shown.map(item => textItem(silenceMeta(item), item.message, digestUrl(input.origin, "/feed", input.workspaceId, { agentId: item.agentId }))), {
      count: silenceShown.extra, url: feedUrl,
    }),
    textSection("Failed overnight", failedShown.shown.map(item => textItem(itemMeta(item, input.brief.timeZone, now), item.summary, actionUrl(item.id))), {
      count: failedShown.extra, url: overflowUrl({ status: "failed", from: input.brief.since }),
    }),
    input.brief.doneCount
      ? doneHighlights.length
        ? textSection("Done overnight", doneHighlights.map(item => textItem(itemMeta(item, input.brief.timeZone, now), item.summary, actionUrl(item.id))), {
          count: doneOverflow, url: doneOverflowUrl, label: doneOverflowLabel(doneOverflow),
        })
        : `Done overnight\n${input.brief.done.map(group => `- ${group.agentName}: ${countLabel(group.count, "completed report")}\n  ${doneGroupUrl(group)}`).join("\n")}`
      : null,
    textSection("Waiting overnight", waitingShown.shown.map(item => textItem(itemMeta(item, input.brief.timeZone, now), item.summary, actionUrl(item.id))), {
      count: waitingShown.extra, url: overflowUrl({ status: "pending", from: input.brief.since }),
    }),
    olderCount > 0 ? `Older open items: ${olderParts.join(", ")} — Review in feed\n${openUrl}` : null,
    `Open the feed: ${feedUrl}`,
    `Adjust or turn off this morning email: ${settingsUrl}`,
    "Silence alerts can be false alarms if an agent ran without reporting. Monologue only knows what was reported.",
  ].filter(Boolean);

  const viewLink = (url: string) => `<a href="${escapeHtml(url)}" style="font-size:13px;line-height:1.4;color:#b64224;text-decoration:underline">View</a>`;
  const htmlRow = (agentName: string, detail: string, summary: string, url: string) =>
    `<div style="border-top:1px solid #e8e5dd;padding:12px 0"><p style="margin:0;font-size:13px;line-height:1.4;color:#75736c"><strong style="color:#20201d;font-weight:bold">${escapeHtml(agentName)}</strong>${detail ? escapeHtml(` · ${detail}`) : ""}</p><p style="margin:4px 0 0;font-size:15px;line-height:1.45;color:#20201d">${escapeHtml(oneLineSummary(summary))} ${viewLink(url)}</p></div>`;

  const htmlSection = (title: string, rows: string[], overflow?: { count: number; url: string; label?: string }) => {
    if (!rows.length) return "";
    const extra = overflow && overflow.count > 0
      ? `<p style="margin:8px 0 0;font-size:13px;line-height:1.4"><a href="${escapeHtml(overflow.url)}" style="color:#b64224;text-decoration:underline">${escapeHtml(overflow.label ?? `+ ${overflow.count} more in feed`)}</a></p>`
      : "";
    return `<h2 style="font-size:16px;line-height:1.3;margin:24px 0 4px;color:#20201d">${escapeHtml(title)}</h2>${rows.join("")}${extra}`;
  };

  const doneHtml = input.brief.doneCount
    ? doneHighlights.length
      ? htmlSection("Done overnight", doneHighlights.map(item => htmlRow(item.agentName, itemDetail(item, input.brief.timeZone, now), item.summary, actionUrl(item.id))), {
        count: doneOverflow, url: doneOverflowUrl, label: doneOverflowLabel(doneOverflow),
      })
      : `<h2 style="font-size:16px;line-height:1.3;margin:24px 0 8px;color:#20201d">Done overnight</h2><ul style="margin:0;padding-left:18px;line-height:1.6;color:#20201d">${input.brief.done.map(group => `<li>${escapeHtml(group.agentName)}: <a href="${escapeHtml(doneGroupUrl(group))}" style="color:#b64224;text-decoration:underline">${escapeHtml(countLabel(group.count, "completed report"))}</a></li>`).join("")}</ul>`
    : "";

  const olderHtml = olderCount > 0
    ? `<p style="margin:28px 0 0;padding-top:16px;border-top:1px solid #e8e5dd;font-size:14px;line-height:1.5;color:#20201d">Older open items: ${escapeHtml(olderParts.join(", "))} — <a href="${escapeHtml(openUrl)}" style="color:#b64224;text-decoration:underline">Review in feed</a></p>`
    : "";

  const html = `<div style="background:#fbfaf6;padding:32px 16px;font-family:Arial,Helvetica,sans-serif;color:#20201d"><div style="max-width:560px;margin:auto"><p style="margin:0 0 12px;font-size:20px;font-weight:bold">Monologue Agent Feed</p><h1 style="margin:0 0 8px;font-size:28px;line-height:1.2">${escapeHtml(workspace)} morning brief</h1><p style="margin:0 0 8px;font-size:15px;line-height:1.5;color:#75736c">${escapeHtml(subject)}</p>${htmlSection("Needs you", needsShown.shown.map(item => htmlRow(item.agentName, itemDetail(item, input.brief.timeZone, now), item.summary, actionUrl(item.id))), { count: needsShown.extra, url: overflowUrl({ status: "attention" }) })}${htmlSection("Hasn't reported", silenceShown.shown.map(item => htmlRow(silenceMeta(item), "", item.message, digestUrl(input.origin, "/feed", input.workspaceId, { agentId: item.agentId }))), { count: silenceShown.extra, url: feedUrl })}${htmlSection("Failed overnight", failedShown.shown.map(item => htmlRow(item.agentName, itemDetail(item, input.brief.timeZone, now), item.summary, actionUrl(item.id))), { count: failedShown.extra, url: overflowUrl({ status: "failed", from: input.brief.since }) })}${doneHtml}${htmlSection("Waiting overnight", waitingShown.shown.map(item => htmlRow(item.agentName, itemDetail(item, input.brief.timeZone, now), item.summary, actionUrl(item.id))), { count: waitingShown.extra, url: overflowUrl({ status: "pending", from: input.brief.since }) })}${olderHtml}<p style="margin:28px 0"><a href="${escapeHtml(feedUrl)}" style="display:inline-block;background:#20201d;color:#fff;text-decoration:none;padding:15px 22px;border-radius:12px;font-weight:bold">Open your feed</a></p><p style="font-size:13px;line-height:1.6;color:#75736c">Silence alerts can be false alarms if an agent ran without reporting. Monologue only knows what was reported.</p><p style="font-size:12px;line-height:1.6;color:#75736c"><a href="${escapeHtml(settingsUrl)}" style="color:#75736c">Adjust or turn off the morning email</a></p></div></div>`;

  return { subject, text: textSections.join("\n\n"), html, openCount: morningBriefOpenCount(input.brief) };
}

export async function sendMorningBriefEmail(input: {
  workspaceId: string;
  to: string;
  workspaceName: string;
  origin: string;
  brief: MorningBrief;
  localDate: string;
}): Promise<MorningEmailStatus> {
  if (!morningEmailConfigured()) return "not_configured";
  try {
    const email = buildMorningBriefEmail(input);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `morning-brief/${input.workspaceId}/${input.localDate}`,
      },
      body: JSON.stringify({
        from: process.env.MONOLOGUE_EMAIL_FROM, to: [input.to], subject: email.subject, text: email.text, html: email.html,
        ...(process.env.MONOLOGUE_EMAIL_REPLY_TO && { reply_to: process.env.MONOLOGUE_EMAIL_REPLY_TO }),
      }),
      signal: AbortSignal.timeout(8_000),
    });
    const result = await response.json().catch(() => null);
    return response.ok && typeof result?.id === "string" && result.id.length > 0 ? "sent" : "unconfirmed";
  } catch { return "unconfirmed"; }
}
