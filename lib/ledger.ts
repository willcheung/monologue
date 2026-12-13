export type LedgerAction = {
  occurredAt: Date;
  status: string;
  category: string;
  system: string;
  agentId?: string | null;
  agentName: string;
};

export type LedgerCount = { name: string; count: number };
export type LedgerAgent = LedgerCount & { id: string | null };

export type WeeklyLedger = {
  periodLabel: string;
  snapshotLabel: string;
  totalChanges: number;
  failedAttempts: number;
  activeAgents: number;
  topAgent: LedgerCount | null;
  topSystem: LedgerCount | null;
  busiestDay: { name: string; count: number } | null;
  agents: LedgerAgent[];
  categories: LedgerCount[];
  days: Array<{ key: string; weekday: string; dateLabel: string; count: number; agents: LedgerAgent[] }>;
};

const DAY = 24 * 60 * 60 * 1000;

export function validatedTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format();
    return timeZone;
  } catch { return "UTC"; }
}

export function createDayKeyFormatter(timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    year:"numeric",
    month:"2-digit",
    day:"2-digit",
    timeZone,
  });
  return (date: Date) => {
    const parts = formatter.formatToParts(date);
    const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value;
    return `${value("year")}-${value("month")}-${value("day")}`;
  };
}

export function dayKey(date: Date, timeZone: string) {
  return createDayKeyFormatter(timeZone)(date);
}

export function shiftDayKey(value: string, days: number) {
  const date = new Date(`${value}T12:00:00Z`);
  return new Date(date.getTime() + days * DAY).toISOString().slice(0, 10);
}

export function keyDate(value: string) {
  return new Date(`${value}T12:00:00Z`);
}

function ranked(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Array.from(counts, ([name, count]) => ({ name, count }))
    .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name));
}

export function ledgerAgentKey(id: string | null | undefined, name: string) {
  return id == null ? `legacy:${name}` : `agent:${id}`;
}

function rankedAgents(actions: LedgerAction[]) {
  const counts = new Map<string, LedgerAgent>();
  for (const action of actions) {
    const id = action.agentId ?? null;
    const mapKey = ledgerAgentKey(id, action.agentName);
    const current = counts.get(mapKey);
    counts.set(mapKey, { id, name:action.agentName, count:(current?.count ?? 0) + 1 });
  }
  return Array.from(counts.values()).sort((left, right) => right.count - left.count || left.name.localeCompare(right.name));
}

export function buildWeeklyLedger(actions: LedgerAction[], now = new Date(), timeZone = "UTC"): WeeklyLedger {
  const dateKey = createDayKeyFormatter(timeZone);
  const endKey = dateKey(now);
  const startKey = shiftDayKey(endKey, -6);
  const completed: LedgerAction[] = [];
  const byDay = new Map<string, LedgerAction[]>();
  let failedAttempts = 0;
  for (const action of actions) {
    if (!Number.isFinite(action.occurredAt.getTime()) || action.occurredAt > now) continue;
    const key = dateKey(action.occurredAt);
    if (key < startKey || key > endKey) continue;
    if (action.status === "failed") failedAttempts++;
    if (action.status !== "completed") continue;
    completed.push(action);
    const day = byDay.get(key);
    if (day) day.push(action);
    else byDay.set(key, [action]);
  }

  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
  const dateLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const periodDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const topAgents = rankedAgents(completed);
  const topSystems = ranked(completed.map((action) => action.system));
  const days = Array.from({ length: 7 }, (_, index) => {
    const currentKey = shiftDayKey(startKey, index);
    const date = keyDate(currentKey);
    const day = byDay.get(currentKey) ?? [];
    return {
      key:currentKey,
      weekday:weekday.format(date),
      dateLabel:dateLabel.format(date),
      count:day.length,
      agents:rankedAgents(day),
    };
  });
  const busiest = [...days].sort((left, right) => right.count - left.count)[0];

  return {
    periodLabel: `${periodDate.format(keyDate(startKey))}–${periodDate.format(keyDate(endKey))}`,
    snapshotLabel: periodDate.format(keyDate(endKey)),
    totalChanges: completed.length,
    failedAttempts,
    activeAgents: topAgents.length,
    topAgent: topAgents[0] ?? null,
    topSystem: topSystems[0] ?? null,
    busiestDay: busiest?.count ? { name:`${busiest.weekday} · ${busiest.dateLabel}`, count:busiest.count } : null,
    agents: topAgents,
    categories: ranked(completed.map((action) => action.category)),
    days,
  };
}

export function weeklyLedgerBounds(now = new Date(), timeZone = "UTC") {
  const dateKey = createDayKeyFormatter(timeZone);
  const endKey = dateKey(now);
  const startKey = shiftDayKey(endKey, -6);
  // A local date can start at 01:00 or have two midnights. Find the first
  // instant whose calendar date has reached the target, across all UTC offsets.
  function startOfDate(key: string) {
    const target = Date.parse(`${key}T00:00:00Z`);
    let low = target - DAY;
    let high = target + DAY;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (dateKey(new Date(mid)) < key) low = mid;
      else high = mid;
    }
    return high;
  }
  return { from: new Date(startOfDate(startKey)), to: new Date(startOfDate(shiftDayKey(endKey, 1)) - 1) };
}
