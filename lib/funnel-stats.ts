import { existsSync } from "node:fs";
import path from "node:path";
import { createClient, type Client, type InValue } from "@libsql/client";
import { reportSource } from "./signup-attribution";

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const EXCLUSION_NOTE = "The schema has no test or internal account flag. Counts include every row.";

export const FUNNEL_SELECTS = {
  users: 'SELECT "id", "createdAt", "signupSource" FROM "user"',
  apiKeys: 'SELECT "workspaceId", "createdAt" FROM "ApiKey"',
  actions: 'SELECT "workspaceId", "reportedByUserId", "createdAt" FROM "Action"',
  workspaces: 'SELECT "id", "personalOwnerId", "ownerId" FROM "Workspace"',
} as const;

export const READ_ONLY_PRAGMA = "PRAGMA query_only = ON";

export const METRICS = {
  newSignups: {
    label: "New signups",
    tables: ["user"] as const,
    definition: "Rows in user whose createdAt falls in the window. Cloud sign-up creates that user and a personal workspace in the same request. Shared workspaces created later are not signups, so workspace rows are not counted.",
  },
  workspacesConnected: {
    label: "Workspaces that connected an agent",
    tables: ["ApiKey"] as const,
    definition: "Distinct ApiKey.workspaceId values with ApiKey.createdAt in the window. Manual keys, claimed agent connections, and MCP OAuth approvals all insert an ApiKey. Pending AgentConnection rows that were never claimed do not count. Revoked keys still count.",
  },
  workspacesFirstReport: {
    label: "Workspaces with a first report",
    tables: ["Action"] as const,
    definition: "Distinct workspaces whose earliest Action.createdAt falls in the window. createdAt is when the report was stored. occurredAt is the time the agent supplied and is not used. All time is every workspace with at least one action.",
  },
  weeklyActiveReportingWorkspaces: {
    label: "Weekly active reporting workspaces",
    tables: ["Action"] as const,
    definition: "Distinct workspaces with at least one Action.createdAt in the window. The last-7-days value is the north star. The previous-7-days value is that earlier week. All time is workspaces that have ever reported, not a weekly rate.",
  },
  medianSignupToFirstReport: {
    label: "Median signup to first report",
    tables: ["user", "Workspace", "Action"] as const,
    definition: "Among users whose user.createdAt falls in the window, the median of first report minus signup. A user's first report is the earlier of the earliest Action.createdAt in the workspace with Workspace.personalOwnerId equal to that user, and the earliest action with reportedByUserId equal to that user. Users who have not reported are left out of the median. The ratio is how many signups in the window have a first report.",
  },
} as const;

export const SOURCE_BREAKDOWN = {
  label: "By signup source",
  tables: ["user", "Workspace", "ApiKey", "Action"] as const,
  definition: "First-touch source saved on user.signupSource when the user is created. direct is a landing with no campaign parameter and no external referrer. unknown is an empty source, including users created before capture. utm_source wins, then ref, then the referrer host. x.com, t.co, and twitter.com are x; reddit.com is reddit; news.ycombinator.com is hackernews; producthunt.com is producthunt. ref=share and utm_source=share are share. Any other external referrer keeps its host. Connection and first-report rows use the personal owner's source, or the workspace owner when there is no personal owner. Each table sums to the matching metric.",
} as const;

export type WindowCounts = {
  last7Days: number;
  previous7Days: number;
  allTime: number;
};

export type SourceWindow = WindowCounts & { source: string };

export type MedianWindow = {
  medianMs: number | null;
  signups: number;
  withFirstReport: number;
};

export type DatabaseLabel = {
  source: "demo" | "sqlite" | "turso";
  description: string;
};

export type FunnelConnection =
  | { kind: "file"; path: string }
  | { kind: "libsql"; url: string; authToken: string };

type MetricInfo<Tables extends readonly string[]> = {
  label: string;
  definition: string;
  tables: Tables;
};

export type FunnelReport = {
  generatedAt: string;
  database: DatabaseLabel;
  includesTestAndInternalAccounts: true;
  exclusionNote: string;
  windows: {
    last7Days: { start: string; end: string; endInclusive: true };
    previous7Days: { start: string; end: string; endInclusive: false };
    allTime: { start: null; end: null };
  };
  northStar: number;
  metrics: {
    newSignups: WindowCounts & MetricInfo<readonly ["user"]>;
    workspacesConnected: WindowCounts & MetricInfo<readonly ["ApiKey"]>;
    workspacesFirstReport: WindowCounts & MetricInfo<readonly ["Action"]>;
    weeklyActiveReportingWorkspaces: WindowCounts & MetricInfo<readonly ["Action"]> & { northStar: true };
    medianSignupToFirstReport: MetricInfo<readonly ["user", "Workspace", "Action"]> & {
      last7Days: MedianWindow;
      previous7Days: MedianWindow;
      allTime: MedianWindow;
    };
    bySource: MetricInfo<readonly ["user", "Workspace", "ApiKey", "Action"]> & {
      signups: SourceWindow[];
      workspacesConnected: SourceWindow[];
      workspacesFirstReport: SourceWindow[];
    };
  };
};

export type FunnelInput = {
  users: Array<{ id: string; createdAt: number; source?: string | null }>;
  apiKeys: Array<{ workspaceId: string; createdAt: number }>;
  actions: Array<{ workspaceId: string; reportedByUserId: string | null; createdAt: number }>;
  workspaces: Array<{ id: string; personalOwnerId: string | null; ownerId?: string | null }>;
};

export type DatabaseEnv = {
  demoMode: boolean;
  cloudMode: boolean;
  tursoDatabaseUrl?: string;
  tursoAuthToken?: string;
  databaseUrl?: string;
  schemaDir: string;
  demoBundlePath: string;
  demoWritablePath: string;
  demoWritableExists: boolean;
};

type Window = { start: number; end: number; endInclusive: boolean };

export function funnelWindows(now: Date) {
  const end = now.getTime();
  return {
    last7Days: { start: end - WEEK_MS, end, endInclusive: true as const },
    previous7Days: { start: end - 2 * WEEK_MS, end: end - WEEK_MS, endInclusive: false as const },
  };
}

export function parseTimestamp(value: unknown): number {
  if (value instanceof Date) {
    const time = value.getTime();
    if (Number.isNaN(time)) throw new Error("Unreadable timestamp");
    return time;
  }
  if (typeof value === "bigint") return parseTimestamp(Number(value));
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Unreadable timestamp");
    return Math.abs(value) >= 1e11 ? value : value * 1000;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return parseTimestamp(Number(trimmed));
    const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(trimmed)
      ? `${trimmed.replace(" ", "T")}Z`
      : trimmed;
    const time = Date.parse(normalized);
    if (Number.isNaN(time)) throw new Error("Unreadable timestamp");
    return time;
  }
  throw new Error("Unreadable timestamp");
}

export function sqlitePathFromDatabaseUrl(databaseUrl: string, schemaDir: string) {
  if (!databaseUrl.startsWith("file:")) {
    throw new Error("DATABASE_URL must be a SQLite file: URL. The hosted database is selected only when MONOLOGUE_MODE=cloud and TURSO_DATABASE_URL is set.");
  }
  let pathname = databaseUrl.slice("file:".length);
  const query = pathname.indexOf("?");
  if (query !== -1) pathname = pathname.slice(0, query);
  pathname = decodeURIComponent(pathname);
  if (pathname.startsWith("//")) {
    const slash = pathname.indexOf("/", 2);
    pathname = slash === -1 ? "/" : pathname.slice(slash);
  }
  if (!path.isAbsolute(pathname)) pathname = path.resolve(schemaDir, pathname);
  return pathname;
}

function present(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function selectFunnelDatabase(env: DatabaseEnv): { connection: FunnelConnection; label: DatabaseLabel } {
  if (env.demoMode) {
    const filePath = env.demoWritableExists ? env.demoWritablePath : env.demoBundlePath;
    return {
      connection: { kind: "file", path: filePath },
      label: {
        source: "demo",
        description: "Demo database (MONOLOGUE_DEMO_MODE=1), opened read-only. This is not the hosted database.",
      },
    };
  }

  const tursoUrl = present(env.tursoDatabaseUrl);
  if (env.cloudMode && tursoUrl) {
    const authToken = present(env.tursoAuthToken);
    if (!authToken) {
      throw new Error("Cloud mode uses TURSO_DATABASE_URL and requires TURSO_AUTH_TOKEN. The token and database URL were not printed.");
    }
    if (tursoUrl.startsWith("file:")) {
      return {
        connection: { kind: "file", path: sqlitePathFromDatabaseUrl(tursoUrl, env.schemaDir) },
        label: {
          source: "turso",
          description: "SQLite file from TURSO_DATABASE_URL, opened read-only. The auth token and database URL are not shown.",
        },
      };
    }
    return {
      connection: { kind: "libsql", url: tursoUrl, authToken },
      label: {
        source: "turso",
        description: "Hosted libSQL from TURSO_DATABASE_URL. SELECT only. The auth token and database URL are not shown.",
      },
    };
  }

  const databaseUrl = present(env.databaseUrl);
  if (!databaseUrl) {
    throw new Error("No database selected. Set DATABASE_URL, or set MONOLOGUE_MODE=cloud with TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.");
  }
  const filePath = sqlitePathFromDatabaseUrl(databaseUrl, env.schemaDir);
  const ignoredHosted = tursoUrl
    ? " TURSO_DATABASE_URL is set, but MONOLOGUE_MODE is not cloud, so the hosted database is not used."
    : "";
  return {
    connection: { kind: "file", path: filePath },
    label: {
      source: "sqlite",
      description: `SQLite file ${filePath} from DATABASE_URL, opened read-only.${ignoredHosted}`,
    },
  };
}

export function assertSelectOnly(sql: string) {
  const statement = sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ").trim();
  if (!/^select\b/i.test(statement) || statement.includes(";") || /\b(insert|update|delete|drop|alter|create|replace|attach|detach|reindex|vacuum|begin|commit|rollback|pragma|grant|revoke|truncate)\b/i.test(statement)) {
    throw new Error("Refusing to run a statement that is not a single SELECT");
  }
}

export async function openFunnelDatabase(connection: FunnelConnection): Promise<Client> {
  if (connection.kind === "file") {
    if (!existsSync(connection.path)) throw new Error(`SQLite database does not exist: ${connection.path}`);
    const client = createClient({ url: `file:${connection.path}` });
    try {
      await client.execute(READ_ONLY_PRAGMA);
      return client;
    } catch (error) {
      client.close();
      throw error;
    }
  }
  return createClient({ url: connection.url, authToken: connection.authToken });
}

export async function executeSelect(client: Pick<Client, "execute">, sql: string) {
  assertSelectOnly(sql);
  const result = await client.execute(sql);
  return result.rows.map((row) => {
    const record: Record<string, InValue> = {};
    for (const column of result.columns) record[column] = row[column];
    return record;
  });
}

function requiredTime(value: unknown, column: string) {
  try {
    return parseTimestamp(value);
  } catch {
    throw new Error(`Unreadable timestamp in ${column}`);
  }
}

function text(value: unknown) {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed || null;
}

export function funnelInputFromRows(rows: {
  users: Array<Record<string, unknown>>;
  apiKeys: Array<Record<string, unknown>>;
  actions: Array<Record<string, unknown>>;
  workspaces: Array<Record<string, unknown>>;
}): FunnelInput {
  return {
    users: rows.users.map((row) => ({
      id: String(row.id),
      createdAt: requiredTime(row.createdAt, "user.createdAt"),
      source: text(row.signupSource),
    })),
    apiKeys: rows.apiKeys.map((row) => ({
      workspaceId: String(row.workspaceId),
      createdAt: requiredTime(row.createdAt, "ApiKey.createdAt"),
    })),
    actions: rows.actions.map((row) => ({
      workspaceId: String(row.workspaceId),
      reportedByUserId: text(row.reportedByUserId),
      createdAt: requiredTime(row.createdAt, "Action.createdAt"),
    })),
    workspaces: rows.workspaces.map((row) => ({
      id: String(row.id),
      personalOwnerId: text(row.personalOwnerId),
      ownerId: text(row.ownerId),
    })),
  };
}

export async function loadFunnelInput(client: Pick<Client, "execute">): Promise<FunnelInput> {
  try {
    const [users, apiKeys, actions, workspaces] = await Promise.all([
      executeSelect(client, FUNNEL_SELECTS.users),
      executeSelect(client, FUNNEL_SELECTS.apiKeys),
      executeSelect(client, FUNNEL_SELECTS.actions),
      executeSelect(client, FUNNEL_SELECTS.workspaces),
    ]);
    return funnelInputFromRows({ users, apiKeys, actions, workspaces });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("signupSource")) {
      throw new Error("The database has no user.signupSource column. Apply the additive signup attribution migration, then run this again.");
    }
    throw error;
  }
}

function inWindow(at: number, window: Window) {
  return at >= window.start && (window.endInclusive ? at <= window.end : at < window.end);
}

function countInWindows(times: number[], last: Window, previous: Window): WindowCounts {
  let last7Days = 0;
  let previous7Days = 0;
  for (const time of times) {
    if (inWindow(time, last)) last7Days += 1;
    else if (inWindow(time, previous)) previous7Days += 1;
  }
  return { last7Days, previous7Days, allTime: times.length };
}

function distinctInWindow(events: Array<{ id: string; at: number }>, window: Window | null) {
  const ids = new Set<string>();
  for (const event of events) {
    if (!window || inWindow(event.at, window)) ids.add(event.id);
  }
  return ids.size;
}

function earliestById(events: Array<{ id: string; at: number }>) {
  const first = new Map<string, number>();
  for (const event of events) {
    const current = first.get(event.id);
    if (current === undefined || event.at < current) first.set(event.id, event.at);
  }
  return first;
}

function compareSources(left: SourceWindow, right: SourceWindow) {
  return right.allTime - left.allTime || right.last7Days - left.last7Days || left.source.localeCompare(right.source);
}

function distinctBySource(events: Array<{ id: string; at: number; source: string }>, last: Window, previous: Window) {
  const buckets = new Map<string, { last: Set<string>; previous: Set<string>; all: Set<string> }>();
  for (const event of events) {
    const bucket = buckets.get(event.source) ?? { last: new Set<string>(), previous: new Set<string>(), all: new Set<string>() };
    bucket.all.add(event.id);
    if (inWindow(event.at, last)) bucket.last.add(event.id);
    else if (inWindow(event.at, previous)) bucket.previous.add(event.id);
    buckets.set(event.source, bucket);
  }
  return [...buckets.entries()].map(([source, bucket]): SourceWindow => ({
    source,
    last7Days: bucket.last.size,
    previous7Days: bucket.previous.size,
    allTime: bucket.all.size,
  })).filter((row) => row.allTime > 0).sort(compareSources);
}

function sourceBreakdown(input: FunnelInput, last: Window, previous: Window, firstAction: Map<string, number>) {
  const sourceByUser = new Map(input.users.map((user) => [user.id, reportSource(user.source)]));
  const sourceByWorkspace = new Map(input.workspaces.map((workspace) => {
    const ownerId = workspace.personalOwnerId || workspace.ownerId || null;
    return [workspace.id, ownerId ? sourceByUser.get(ownerId) ?? "unknown" : "unknown"] as const;
  }));
  const workspaceSource = (id: string) => sourceByWorkspace.get(id) ?? "unknown";
  return {
    ...SOURCE_BREAKDOWN,
    signups: distinctBySource(input.users.map((user) => ({
      id: user.id,
      at: user.createdAt,
      source: sourceByUser.get(user.id) ?? "unknown",
    })), last, previous),
    workspacesConnected: distinctBySource(input.apiKeys.map((key) => ({
      id: key.workspaceId,
      at: key.createdAt,
      source: workspaceSource(key.workspaceId),
    })), last, previous),
    workspacesFirstReport: distinctBySource([...firstAction.entries()].map(([id, at]) => ({
      id,
      at,
      source: workspaceSource(id),
    })), last, previous),
  };
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function activationCohort(
  users: FunnelInput["users"],
  firstByUser: Map<string, number>,
  window: Window | null,
): MedianWindow {
  const durations: number[] = [];
  let signups = 0;
  for (const user of users) {
    if (window && !inWindow(user.createdAt, window)) continue;
    signups += 1;
    const first = firstByUser.get(user.id);
    if (first === undefined) continue;
    durations.push(first - user.createdAt);
  }
  return { medianMs: median(durations), signups, withFirstReport: durations.length };
}

export function computeFunnel(input: FunnelInput, now: Date, database: DatabaseLabel): FunnelReport {
  const { last7Days, previous7Days } = funnelWindows(now);
  const keyEvents = input.apiKeys.map((key) => ({ id: key.workspaceId, at: key.createdAt }));
  const actionEvents = input.actions.map((action) => ({ id: action.workspaceId, at: action.createdAt }));
  const firstAction = earliestById(actionEvents);
  const firstActionTimes = [...firstAction.values()];

  const personalByUser = new Map<string, string>();
  for (const workspace of input.workspaces) {
    if (workspace.personalOwnerId) personalByUser.set(workspace.personalOwnerId, workspace.id);
  }
  const firstByReporter = earliestById(input.actions.flatMap((action) => (
    action.reportedByUserId ? [{ id: action.reportedByUserId, at: action.createdAt }] : []
  )));
  const firstByUser = new Map<string, number>();
  for (const user of input.users) {
    const personalWorkspaceId = personalByUser.get(user.id);
    const times = [firstByReporter.get(user.id), personalWorkspaceId ? firstAction.get(personalWorkspaceId) : undefined]
      .filter((time): time is number => time !== undefined);
    if (times.length) firstByUser.set(user.id, Math.min(...times));
  }

  const connected = {
    last7Days: distinctInWindow(keyEvents, last7Days),
    previous7Days: distinctInWindow(keyEvents, previous7Days),
    allTime: distinctInWindow(keyEvents, null),
  };
  const firstReportCounts = countInWindows(firstActionTimes, last7Days, previous7Days);
  const weeklyActive = {
    last7Days: distinctInWindow(actionEvents, last7Days),
    previous7Days: distinctInWindow(actionEvents, previous7Days),
    allTime: distinctInWindow(actionEvents, null),
  };

  return {
    generatedAt: now.toISOString(),
    database,
    includesTestAndInternalAccounts: true,
    exclusionNote: EXCLUSION_NOTE,
    windows: {
      last7Days: { start: new Date(last7Days.start).toISOString(), end: new Date(last7Days.end).toISOString(), endInclusive: true },
      previous7Days: { start: new Date(previous7Days.start).toISOString(), end: new Date(previous7Days.end).toISOString(), endInclusive: false },
      allTime: { start: null, end: null },
    },
    northStar: weeklyActive.last7Days,
    metrics: {
      newSignups: { ...METRICS.newSignups, ...countInWindows(input.users.map((user) => user.createdAt), last7Days, previous7Days) },
      workspacesConnected: { ...METRICS.workspacesConnected, ...connected },
      workspacesFirstReport: { ...METRICS.workspacesFirstReport, ...firstReportCounts },
      weeklyActiveReportingWorkspaces: { ...METRICS.weeklyActiveReportingWorkspaces, ...weeklyActive, northStar: true },
      medianSignupToFirstReport: {
        ...METRICS.medianSignupToFirstReport,
        last7Days: activationCohort(input.users, firstByUser, last7Days),
        previous7Days: activationCohort(input.users, firstByUser, previous7Days),
        allTime: activationCohort(input.users, firstByUser, null),
      },
      bySource: sourceBreakdown(input, last7Days, previous7Days, firstAction),
    },
  };
}

export function formatDuration(ms: number | null) {
  if (ms === null) return "n/a";
  const sign = ms < 0 ? "-" : "";
  const abs = Math.abs(ms);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (abs < minute) return `${sign}${Math.round(abs / 1000)}s`;
  if (abs < hour) return `${sign}${Math.round(abs / minute)}m`;
  if (abs < 2 * day) return `${sign}${(abs / hour).toFixed(1)}h`;
  return `${sign}${(abs / day).toFixed(1)}d`;
}

function ratio(window: MedianWindow) {
  return `${window.withFirstReport}/${window.signups}`;
}

function formatTable(rows: string[][]) {
  const widths = rows[0].map((_, index) => Math.max(...rows.map((row) => row[index].length)));
  return rows.map((row) => row.map((cell, index) => index === 0 ? cell.padEnd(widths[0]) : cell.padStart(widths[index])).join("  ")).join("\n");
}

function formatSourceSection(title: string, rows: SourceWindow[]) {
  if (!rows.length) return `${title}\n(none)`;
  return `${title}\n${formatTable([
    ["Source", "Last 7 days", "Previous 7 days", "All time"],
    ...rows.map((row) => [row.source, String(row.last7Days), String(row.previous7Days), String(row.allTime)]),
  ])}`;
}

export function formatFunnelReport(report: FunnelReport) {
  const median = report.metrics.medianSignupToFirstReport;
  const lines = [
    ["Metric", "Last 7 days", "Previous 7 days", "All time"],
    [METRICS.newSignups.label, String(report.metrics.newSignups.last7Days), String(report.metrics.newSignups.previous7Days), String(report.metrics.newSignups.allTime)],
    [METRICS.workspacesConnected.label, String(report.metrics.workspacesConnected.last7Days), String(report.metrics.workspacesConnected.previous7Days), String(report.metrics.workspacesConnected.allTime)],
    [METRICS.workspacesFirstReport.label, String(report.metrics.workspacesFirstReport.last7Days), String(report.metrics.workspacesFirstReport.previous7Days), String(report.metrics.workspacesFirstReport.allTime)],
    [METRICS.weeklyActiveReportingWorkspaces.label, String(report.metrics.weeklyActiveReportingWorkspaces.last7Days), String(report.metrics.weeklyActiveReportingWorkspaces.previous7Days), String(report.metrics.weeklyActiveReportingWorkspaces.allTime)],
    [METRICS.medianSignupToFirstReport.label, formatDuration(median.last7Days.medianMs), formatDuration(median.previous7Days.medianMs), formatDuration(median.allTime.medianMs)],
    ["Reported / signups in window", ratio(median.last7Days), ratio(median.previous7Days), ratio(median.allTime)],
  ];
  const table = formatTable(lines);
  const sources = report.metrics.bySource;
  const definitions = [...Object.values(METRICS), SOURCE_BREAKDOWN].map((metric) => `${metric.label} (${metric.tables.join(", ")}): ${metric.definition}`).join("\n");
  return [
    "Monologue Agent Feed funnel",
    `Generated ${report.generatedAt}`,
    report.database.description,
    `North star, weekly active reporting workspaces in the last 7 days: ${report.northStar}`,
    `Last 7 days ${report.windows.last7Days.start} through ${report.windows.last7Days.end}, inclusive.`,
    `Previous 7 days ${report.windows.previous7Days.start} inclusive through ${report.windows.previous7Days.end}, exclusive.`,
    "All time includes every stored row, including timestamps after this run.",
    report.exclusionNote,
    "",
    table,
    "",
    formatSourceSection("Signups by source", sources.signups),
    "",
    formatSourceSection("Workspaces that connected an agent, by source", sources.workspacesConnected),
    "",
    formatSourceSection("Workspaces with a first report, by source", sources.workspacesFirstReport),
    "",
    definitions,
  ].join("\n");
}
