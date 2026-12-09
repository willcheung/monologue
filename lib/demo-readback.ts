// Sample answers use only fields both read_timeline and GET /api/actions return:
// agent name, summary, status, and occurredAt. Raw metadata (failure reasons,
// before/after values) is excluded from read_timeline, so it stays out of the sample.

export const READBACK_LEAD = "Ask any connected agent what happened.";

const COUNT_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type ReadbackReport = {
  agentName: string;
  summary: string;
  status: string;
  occurredAt: Date | string;
};

export type FeedReadbackCopy = {
  lead: string;
  question: string;
  answer: string;
  brief: string;
};

function occurredAt(action: ReadbackReport) {
  const time = new Date(action.occurredAt).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function shortName(agentName: string) {
  const separator = " · ";
  const index = agentName.indexOf(separator);
  const name = (index === -1 ? agentName : agentName.slice(0, index)).trim();
  return name || agentName.trim();
}

function countLabel(count: number) {
  return count < COUNT_WORDS.length ? COUNT_WORDS[count] : String(count);
}

function joinClauses(items: string[]) {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}

function quoteSummary(summary: string) {
  return `“${summary.trim().replace(/[.]+$/u, "")}”`;
}

function dayLabel(actions: readonly ReadbackReport[]) {
  const keys = actions.map(action => {
    const date = new Date(action.occurredAt);
    if (Number.isNaN(date.getTime())) return "";
    return `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}`;
  });
  if (keys.some(key => !key) || new Set(keys).size !== 1) return null;
  const date = new Date(actions[0].occurredAt);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

function agentLabels(actions: readonly ReadbackReport[]) {
  const chronological = [...actions].sort((a, b) => occurredAt(a) - occurredAt(b) || a.agentName.localeCompare(b.agentName));
  const names: string[] = [];
  for (const action of chronological) {
    if (!names.includes(action.agentName)) names.push(action.agentName);
  }
  const shorts = names.map(shortName);
  return names.map((name, index) => shorts.filter(label => label === shorts[index]).length > 1 ? name : shorts[index]);
}

function statusSentence(actions: readonly ReadbackReport[], status: "failed" | "pending", listed: readonly ReadbackReport[]) {
  if (!actions.length || !listed.length) return "";
  const count = countLabel(actions.length);
  const quotes = listed.map(action => quoteSummary(action.summary));
  const shown = listed.length === actions.length ? joinClauses(quotes) : quotes[0] ?? "";
  const relation = listed.length === actions.length ? ":" : ", including";
  if (status === "failed") return `${count} failed${relation} ${shown}.`;
  const verb = actions.length === 1 ? "is" : "are";
  return `${count} ${verb} still pending${relation} ${shown}.`;
}

export function demoFeedReadback(actions: readonly ReadbackReport[]): FeedReadbackCopy {
  const day = dayLabel(actions);
  const question = day ? `What did my agents do on ${day}?` : "What did my agents do?";
  if (!actions.length) {
    const empty = "Nothing was reported.";
    return { lead: READBACK_LEAD, question, answer: empty, brief: empty };
  }
  const newestFirst = [...actions].sort((a, b) => occurredAt(b) - occurredAt(a) || b.agentName.localeCompare(a.agentName));
  const failed = newestFirst.filter(action => action.status === "failed");
  const pending = newestFirst.filter(action => action.status === "pending");
  const completed = newestFirst.find(action => action.status === "completed");
  const total = `${joinClauses(agentLabels(actions))} reported ${actions.length} ${actions.length === 1 ? "action" : "actions"}${completed ? `, including ${quoteSummary(completed.summary)}` : ""}.`;
  const failedAll = statusSentence(failed, "failed", failed);
  const pendingAll = statusSentence(pending, "pending", pending);
  const failedBrief = statusSentence(failed, "failed", failed.slice(0, 1));
  const pendingBrief = statusSentence(pending, "pending", pending.slice(0, 1));
  return {
    lead: READBACK_LEAD,
    question,
    answer: [total, failedAll, pendingAll].filter(Boolean).join(" "),
    brief: [total, failedBrief, pendingBrief].filter(Boolean).join(" "),
  };
}
