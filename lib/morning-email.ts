import "server-only";
import { isWorkspaceDev } from "./runtime";
import type { MorningBrief } from "./morning-brief";
import { morningBriefOpenCount } from "./morning-brief";

export type MorningEmailStatus = "sent" | "not_configured" | "unconfirmed";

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

export function morningBriefSubject(brief: MorningBrief) {
  const parts = [
    brief.doneCount > 0 ? `${brief.doneCount} done` : null,
    brief.needsYou.filter(item => item.triageState !== "resolved" && item.triageState !== "dismissed").length > 0
      ? `${brief.needsYou.filter(item => item.triageState !== "resolved" && item.triageState !== "dismissed").length} needs you` : null,
    brief.failed.filter(item => item.triageState !== "resolved" && item.triageState !== "dismissed").length > 0
      ? `${brief.failed.filter(item => item.triageState !== "resolved" && item.triageState !== "dismissed").length} failed` : null,
    brief.waiting.filter(item => item.triageState !== "resolved" && item.triageState !== "dismissed").length > 0
      ? `${brief.waiting.filter(item => item.triageState !== "resolved" && item.triageState !== "dismissed").length} waiting` : null,
    brief.hasntReported.length > 0 ? `${brief.hasntReported.length} hasn't reported` : null,
  ].filter(Boolean);
  return parts.join(", ") || "Morning brief";
}

export function buildMorningBriefEmail(input: {
  workspaceId: string;
  workspaceName: string;
  origin: string;
  brief: MorningBrief;
}) {
  const workspace = cleanLabel(input.workspaceName) || "your workspace";
  const feedUrl = digestUrl(input.origin, "/feed", input.workspaceId);
  const settingsUrl = digestUrl(input.origin, "/settings/reports", input.workspaceId);
  const subject = morningBriefSubject(input.brief);
  const openNeeds = input.brief.needsYou.filter(item => item.triageState !== "resolved" && item.triageState !== "dismissed");
  const openFailed = input.brief.failed.filter(item => item.triageState !== "resolved" && item.triageState !== "dismissed");
  const openWaiting = input.brief.waiting.filter(item => item.triageState !== "resolved" && item.triageState !== "dismissed");

  const textSections = [
    `${workspace} morning brief`,
    subject,
    openNeeds.length ? `Needs you\n${openNeeds.map(item => `- ${item.agentName}: ${item.summary}`).join("\n")}` : null,
    openFailed.length ? `Failed\n${openFailed.map(item => `- ${item.agentName}: ${item.summary}`).join("\n")}` : null,
    openWaiting.length ? `Waiting elsewhere\n${openWaiting.map(item => `- ${item.agentName}: ${item.summary}`).join("\n")}` : null,
    input.brief.hasntReported.length ? `Hasn't reported\n${input.brief.hasntReported.map(item => `- ${item.message}\n  ${digestUrl(input.origin, "/feed", input.workspaceId, { agentId: item.agentId })}`).join("\n")}` : null,
    input.brief.doneCount ? `Done\n${input.brief.done.map(group => `- ${group.agentName}: ${countLabel(group.count, "completed report")}`).join("\n")}` : "Done\nNo completed reports in this window.",
    `Open the feed: ${feedUrl}`,
    `Adjust or turn off this morning email: ${settingsUrl}`,
    "Silence alerts can be false alarms if an agent ran without reporting. Monologue only knows what was reported.",
  ].filter(Boolean);

  const htmlList = (title: string, rows: string[]) => rows.length
    ? `<h2 style="font-size:16px;margin:24px 0 8px">${escapeHtml(title)}</h2><ul style="padding-left:18px;line-height:1.6">${rows.join("")}</ul>`
    : "";

  const html = `<div style="background:#fbfaf6;padding:32px 16px;font-family:Arial,sans-serif;color:#20201d"><div style="max-width:560px;margin:auto"><p style="font-size:20px;font-weight:bold">Monologue Agent Feed</p><h1 style="font-size:28px;line-height:1.2">${escapeHtml(workspace)} morning brief</h1><p style="line-height:1.6">${escapeHtml(subject)}</p>${htmlList("Needs you", openNeeds.map(item => `<li><a href="${escapeHtml(digestUrl(input.origin, "/feed", input.workspaceId, { action: item.id }))}">${escapeHtml(item.summary)}</a> · ${escapeHtml(item.agentName)}</li>`))}${htmlList("Failed", openFailed.map(item => `<li><a href="${escapeHtml(digestUrl(input.origin, "/feed", input.workspaceId, { action: item.id }))}">${escapeHtml(item.summary)}</a> · ${escapeHtml(item.agentName)}</li>`))}${htmlList("Waiting elsewhere", openWaiting.map(item => `<li><a href="${escapeHtml(digestUrl(input.origin, "/feed", input.workspaceId, { action: item.id }))}">${escapeHtml(item.summary)}</a> · ${escapeHtml(item.agentName)}</li>`))}${htmlList("Hasn't reported", input.brief.hasntReported.map(item => `<li><a href="${escapeHtml(digestUrl(input.origin, "/feed", input.workspaceId, { agentId: item.agentId }))}">${escapeHtml(item.message)}</a></li>`))}${htmlList("Done", input.brief.done.map(group => `<li>${escapeHtml(group.agentName)}: ${escapeHtml(countLabel(group.count, "completed report"))}</li>`))}<p style="margin:28px 0"><a href="${escapeHtml(feedUrl)}" style="display:inline-block;background:#20201d;color:#fff;text-decoration:none;padding:15px 22px;border-radius:12px;font-weight:bold">Open your feed</a></p><p style="font-size:13px;line-height:1.6;color:#75736c">Silence alerts can be false alarms if an agent ran without reporting. Monologue only knows what was reported.</p><p style="font-size:12px;line-height:1.6;color:#75736c"><a href="${escapeHtml(settingsUrl)}">Adjust or turn off the morning email</a></p></div></div>`;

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
