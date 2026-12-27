import { CATEGORIES, STATUSES, categoryPresentation, type ActionCategory, type ActionStatus } from "./constants";

export const PULSE_MIN_WORKSPACES = 25;
export const PULSE_MIN_ACTIONS = 500;
export const PULSE_MIN_WORKSPACES_PER_ROW = 5;
export const PULSE_CACHE_SECONDS = 3600;

export const PULSE_PLATFORM_IDS = [
  "grok-bot", "claude-code", "codex", "cursor", "chatgpt", "muse", "openclaw", "hermes", "instinct", "other",
] as const;
export type PulsePlatformId = (typeof PULSE_PLATFORM_IDS)[number];

export const PULSE_CATEGORY_COPY: Record<ActionCategory, string> = {
  communication: "Emails, messages, and other notes agents reported sending.",
  calendar: "Meetings booked, moved, or cancelled.",
  purchase: "Orders and purchases agents reported making.",
  reservation: "Tables, tickets, and other bookings.",
  finance: "Payments, invoices, and other money movement.",
  code: "Pushes, pull requests, and other shared code changes.",
  file: "Files created, updated, or shared.",
  task: "Tasks created, updated, or completed.",
  account: "Account and settings changes.",
  crm: "Customer records and follow-ups.",
  database: "Records written or updated.",
  deployment: "Releases and deployments.",
  form: "Forms submitted.",
  other: "Other reported changes that did not fit a listed category.",
};

export const PULSE_PLATFORM_COPY: Record<PulsePlatformId, { label: string; description: string; logo?: string }> = {
  "grok-bot": { label: "Grok Bot", description: "Reported actions from Grok Bot connections.", logo: "/agents/grok-bot.png" },
  "claude-code": { label: "Claude Code", description: "Reported actions from Claude Code connections.", logo: "/agents/claude-code.webp" },
  codex: { label: "Codex", description: "Reported actions from Codex connections.", logo: "/agents/codex.webp" },
  cursor: { label: "Grok Build", description: "Reported actions from Grok Build connections.", logo: "/agents/cursor.webp" },
  chatgpt: { label: "ChatGPT", description: "Reported actions from ChatGPT connections." },
  muse: { label: "Muse", description: "Reported actions from Muse connections.", logo: "/agents/muse.svg" },
  openclaw: { label: "OpenClaw", description: "Reported actions from OpenClaw connections.", logo: "/agents/openclaw.svg" },
  hermes: { label: "Hermes", description: "Reported actions from Hermes connections.", logo: "/agents/hermes.png" },
  instinct: { label: "Instinct", description: "Reported actions from Instinct connections." },
  other: { label: "Other agents", description: "Reported actions from other or unspecified agent platforms." },
};

const PLATFORM_ALIASES: Record<string, PulsePlatformId> = {
  "grok bot": "grok-bot",
  grokbot: "grok-bot",
  "claude code": "claude-code",
  claude: "claude-code",
  codex: "codex",
  cursor: "cursor",
  "grok build": "cursor",
  "grok build (formerly cursor)": "cursor",
  chatgpt: "chatgpt",
  "chat gpt": "chatgpt",
  muse: "muse",
  openclaw: "openclaw",
  "open claw": "openclaw",
  hermes: "hermes",
  instinct: "instinct",
};

const CATEGORY_SET = new Set<string>(CATEGORIES);
const STATUS_SET = new Set<string>(STATUSES);

export type PulseSource = "live" | "sample";

export type PulseRow = {
  id: string;
  rank: number;
  label: string;
  description: string;
  sharePercent: number;
  completedPercent: number;
  failedPercent: number;
  pendingPercent: number;
  logo?: string;
  category?: ActionCategory;
};

export type PulseSnapshot = {
  source: PulseSource;
  categories: PulseRow[];
  platforms: PulseRow[];
};

export type PulseActionFact = {
  category: string;
  status: string;
  workspaceId: string;
  platform: string | null;
  count?: number;
};

const PRIVATE_FIELD_NAMES = [
  "summary", "url", "objectName", "objectType", "project", "agentName", "displayName",
  "workspace", "workspaceId", "email", "userId", "externalId", "metadata", "verb", "system",
] as const;

export function normalizePulseCategory(category: string): ActionCategory {
  return CATEGORY_SET.has(category) ? category as ActionCategory : "other";
}

export function normalizePulseStatus(status: string): ActionStatus | null {
  return STATUS_SET.has(status) ? status as ActionStatus : null;
}

export function normalizePulsePlatform(platform: string | null | undefined): PulsePlatformId {
  if (!platform) return "other";
  const key = platform.trim().toLowerCase().replace(/\s+/g, " ");
  return PLATFORM_ALIASES[key] ?? "other";
}

function roundPercent(part: number, total: number) {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

function rankRows(rows: Omit<PulseRow, "rank">[]): PulseRow[] {
  return rows
    .slice()
    .sort((left, right) => right.sharePercent - left.sharePercent || left.label.localeCompare(right.label))
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

type Bucket = {
  total: number;
  completed: number;
  failed: number;
  pending: number;
  workspaces: Set<string>;
};

function emptyBucket(): Bucket {
  return { total: 0, completed: 0, failed: 0, pending: 0, workspaces: new Set() };
}

function addFact(bucket: Bucket, status: ActionStatus, workspaceId: string, count: number) {
  bucket.total += count;
  bucket[status] += count;
  bucket.workspaces.add(workspaceId);
}

function rowFromBucket(
  id: string,
  label: string,
  description: string,
  bucket: Bucket,
  totalActions: number,
  extras: Pick<PulseRow, "logo" | "category"> = {},
): Omit<PulseRow, "rank"> {
  return {
    id,
    label,
    description,
    sharePercent: roundPercent(bucket.total, totalActions),
    completedPercent: roundPercent(bucket.completed, bucket.total),
    failedPercent: roundPercent(bucket.failed, bucket.total),
    pendingPercent: roundPercent(bucket.pending, bucket.total),
    ...extras,
  };
}

export function pulseSnapshotFromFacts(facts: PulseActionFact[]): PulseSnapshot {
  const categories = new Map<ActionCategory, Bucket>();
  const platforms = new Map<PulsePlatformId, Bucket>();
  const workspaces = new Set<string>();
  let totalActions = 0;

  for (const fact of facts) {
    const status = normalizePulseStatus(fact.status);
    if (!status || !fact.workspaceId) continue;
    const count = fact.count && fact.count > 0 ? fact.count : 1;
    const category = normalizePulseCategory(fact.category);
    const platform = normalizePulsePlatform(fact.platform);
    totalActions += count;
    workspaces.add(fact.workspaceId);
    const categoryBucket = categories.get(category) ?? emptyBucket();
    addFact(categoryBucket, status, fact.workspaceId, count);
    categories.set(category, categoryBucket);
    const platformBucket = platforms.get(platform) ?? emptyBucket();
    addFact(platformBucket, status, fact.workspaceId, count);
    platforms.set(platform, platformBucket);
  }

  if (workspaces.size < PULSE_MIN_WORKSPACES || totalActions < PULSE_MIN_ACTIONS) {
    return samplePulseSnapshot();
  }

  const categoryRows = rankRows([...categories.entries()]
    .filter(([, bucket]) => bucket.workspaces.size >= PULSE_MIN_WORKSPACES_PER_ROW)
    .map(([id, bucket]) => {
      const presentation = categoryPresentation(id);
      return rowFromBucket(id, presentation.label, PULSE_CATEGORY_COPY[id], bucket, totalActions, { category: id });
    }));

  const platformRows = rankRows([...platforms.entries()]
    .filter(([, bucket]) => bucket.workspaces.size >= PULSE_MIN_WORKSPACES_PER_ROW)
    .map(([id, bucket]) => {
      const presentation = PULSE_PLATFORM_COPY[id];
      return rowFromBucket(id, presentation.label, presentation.description, bucket, totalActions, { logo: presentation.logo });
    }));

  if (categoryRows.length === 0) return samplePulseSnapshot();

  return sanitizePulseSnapshot({ source: "live", categories: categoryRows, platforms: platformRows });
}

function sampleRow(
  rank: number,
  id: string,
  label: string,
  description: string,
  sharePercent: number,
  completedPercent: number,
  failedPercent: number,
  extras: Pick<PulseRow, "logo" | "category"> = {},
): PulseRow {
  return {
    id, rank, label, description, sharePercent, completedPercent, failedPercent,
    pendingPercent: Math.round((100 - completedPercent - failedPercent) * 10) / 10,
    ...extras,
  };
}

export function samplePulseSnapshot(): PulseSnapshot {
  const categories = rankRows([
    sampleRow(0, "communication", "Communication", PULSE_CATEGORY_COPY.communication, 24.0, 93.0, 3.0, { category: "communication" }),
    sampleRow(0, "code", "Code", PULSE_CATEGORY_COPY.code, 18.5, 91.0, 5.0, { category: "code" }),
    sampleRow(0, "task", "Task", PULSE_CATEGORY_COPY.task, 12.0, 88.0, 4.0, { category: "task" }),
    sampleRow(0, "calendar", "Calendar", PULSE_CATEGORY_COPY.calendar, 9.5, 95.0, 2.0, { category: "calendar" }),
    sampleRow(0, "file", "File", PULSE_CATEGORY_COPY.file, 8.0, 94.0, 2.5, { category: "file" }),
    sampleRow(0, "deployment", "Deployment", PULSE_CATEGORY_COPY.deployment, 7.0, 86.0, 8.0, { category: "deployment" }),
    sampleRow(0, "other", "Other", PULSE_CATEGORY_COPY.other, 6.5, 87.0, 5.0, { category: "other" }),
    sampleRow(0, "purchase", "Purchase", PULSE_CATEGORY_COPY.purchase, 6.0, 90.0, 4.0, { category: "purchase" }),
    sampleRow(0, "account", "Account", PULSE_CATEGORY_COPY.account, 4.5, 92.0, 3.0, { category: "account" }),
    sampleRow(0, "form", "Form", PULSE_CATEGORY_COPY.form, 4.0, 89.0, 4.0, { category: "form" }),
  ]);
  const platforms = rankRows([
    sampleRow(0, "claude-code", "Claude Code", PULSE_PLATFORM_COPY["claude-code"].description, 22.0, 92.0, 4.0, { logo: PULSE_PLATFORM_COPY["claude-code"].logo }),
    sampleRow(0, "codex", "Codex", PULSE_PLATFORM_COPY.codex.description, 18.0, 90.0, 5.0, { logo: PULSE_PLATFORM_COPY.codex.logo }),
    sampleRow(0, "grok-bot", "Grok Bot", PULSE_PLATFORM_COPY["grok-bot"].description, 16.0, 91.0, 4.0, { logo: PULSE_PLATFORM_COPY["grok-bot"].logo }),
    sampleRow(0, "cursor", "Grok Build", PULSE_PLATFORM_COPY.cursor.description, 14.0, 89.0, 6.0, { logo: PULSE_PLATFORM_COPY.cursor.logo }),
    sampleRow(0, "muse", "Muse", PULSE_PLATFORM_COPY.muse.description, 11.0, 93.0, 3.0, { logo: PULSE_PLATFORM_COPY.muse.logo }),
    sampleRow(0, "chatgpt", "ChatGPT", PULSE_PLATFORM_COPY.chatgpt.description, 8.0, 88.0, 5.0),
    sampleRow(0, "openclaw", "OpenClaw", PULSE_PLATFORM_COPY.openclaw.description, 6.0, 90.0, 4.0, { logo: PULSE_PLATFORM_COPY.openclaw.logo }),
    sampleRow(0, "other", "Other agents", PULSE_PLATFORM_COPY.other.description, 5.0, 86.0, 6.0),
  ]);
  return sanitizePulseSnapshot({ source: "sample", categories, platforms });
}

const ROW_KEYS = ["id", "rank", "label", "description", "sharePercent", "completedPercent", "failedPercent", "pendingPercent", "logo", "category"] as const;

function sanitizeRow(row: PulseRow): PulseRow {
  const clean: PulseRow = {
    id: row.id,
    rank: row.rank,
    label: row.label,
    description: row.description,
    sharePercent: row.sharePercent,
    completedPercent: row.completedPercent,
    failedPercent: row.failedPercent,
    pendingPercent: row.pendingPercent,
  };
  if (row.logo) clean.logo = row.logo;
  if (row.category) clean.category = row.category;
  return clean;
}

export function sanitizePulseSnapshot(snapshot: PulseSnapshot): PulseSnapshot {
  return {
    source: snapshot.source === "live" ? "live" : "sample",
    categories: snapshot.categories.map(sanitizeRow),
    platforms: snapshot.platforms.map(sanitizeRow),
  };
}

export function pulseSnapshotContainsPrivateData(snapshot: PulseSnapshot, needles: string[]) {
  const payload = JSON.stringify(snapshot);
  return needles.some(needle => needle && payload.includes(needle));
}

export function pulsePublicKeys() {
  return { snapshot: ["source", "categories", "platforms"], row: [...ROW_KEYS], privateFields: [...PRIVATE_FIELD_NAMES] };
}
