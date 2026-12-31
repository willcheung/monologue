import { CATEGORIES, STATUSES, categoryPresentation, type ActionCategory, type ActionStatus } from "./constants";

export const PULSE_CACHE_SECONDS = 3600;
export const PULSE_HOME_CATEGORY_LIMIT = 4;

export const PULSE_PLATFORM_IDS = [
  "grok-bot", "claude-code", "codex", "cursor", "chatgpt", "muse", "openclaw", "hermes", "instinct", "other",
] as const;
export type PulsePlatformId = (typeof PULSE_PLATFORM_IDS)[number];

export const PULSE_CATEGORY_COPY: Record<ActionCategory, string> = {
  communication: "Emails, chats, and direct messages agents reported sending.",
  social: "Posts, replies, and updates agents reported publishing on social platforms.",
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
const SOCIAL_SYSTEMS = new Set([
  "x", "twitter", "x (formerly twitter)", "x/twitter", "twitter/x", "x.com", "twitter.com",
  "threads", "threads.net", "threads.com",
  "bluesky", "bsky", "bsky.app",
  "linkedin", "linkedin.com",
  "reddit", "reddit.com",
  "youtube", "youtube.com",
  "instagram", "instagram.com",
  "tiktok", "tiktok.com",
  "mastodon", "mastodon.social",
  "substack", "substack notes", "substack.com",
  "buffer", "buffer.com", "typefully", "typefully.com", "hypefury", "hypefury.com",
]);
const COMMUNICATION_OBJECT_TYPES = new Set([
  "dm", "dms", "direct message", "direct messages", "private message", "private messages",
  "email", "emails", "newsletter",
]);

export type PulseSource = "live" | "empty";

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
  totalActions: number;
  categories: PulseRow[];
  platforms: PulseRow[];
};

export type PulseActionFact = {
  category: string;
  status: string;
  platform: string | null;
  system?: string;
  objectType?: string | null;
  count?: number;
};

const PRIVATE_FIELD_NAMES = [
  "summary", "url", "objectName", "objectType", "project", "agentName", "displayName",
  "workspace", "workspaceId", "email", "userId", "externalId", "metadata", "verb", "system",
] as const;

function normalizePulseName(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizePulseCategory(category: string, system?: string, objectType?: string | null): ActionCategory {
  if (category === "communication" && system && SOCIAL_SYSTEMS.has(normalizePulseName(system))) {
    const messageType = normalizePulseName((objectType ?? "")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " "));
    return COMMUNICATION_OBJECT_TYPES.has(messageType) ? "communication" : "social";
  }
  return CATEGORY_SET.has(category) ? category as ActionCategory : "other";
}

export function normalizePulseStatus(status: string): ActionStatus | null {
  return STATUS_SET.has(status) ? status as ActionStatus : null;
}

export function normalizePulsePlatform(platform: string | null | undefined): PulsePlatformId {
  if (!platform) return "other";
  const key = normalizePulseName(platform);
  return PLATFORM_ALIASES[key] ?? "other";
}

export function formatPulseCount(value: number) {
  return new Intl.NumberFormat("en-US").format(value);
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
};

function emptyBucket(): Bucket {
  return { total: 0, completed: 0, failed: 0, pending: 0 };
}

function addFact(bucket: Bucket, status: ActionStatus, count: number) {
  bucket.total += count;
  bucket[status] += count;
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

export function emptyPulseSnapshot(): PulseSnapshot {
  return { source: "empty", totalActions: 0, categories: [], platforms: [] };
}

export function pulseSnapshotFromFacts(facts: PulseActionFact[]): PulseSnapshot {
  const categories = new Map<ActionCategory, Bucket>();
  const platforms = new Map<PulsePlatformId, Bucket>();
  let totalActions = 0;

  for (const fact of facts) {
    const status = normalizePulseStatus(fact.status);
    if (!status) continue;
    const count = fact.count && fact.count > 0 ? fact.count : 1;
    const category = normalizePulseCategory(fact.category, fact.system, fact.objectType);
    const platform = normalizePulsePlatform(fact.platform);
    totalActions += count;
    const categoryBucket = categories.get(category) ?? emptyBucket();
    addFact(categoryBucket, status, count);
    categories.set(category, categoryBucket);
    const platformBucket = platforms.get(platform) ?? emptyBucket();
    addFact(platformBucket, status, count);
    platforms.set(platform, platformBucket);
  }

  if (totalActions < 1) return emptyPulseSnapshot();

  const categoryRows = rankRows([...categories.entries()].map(([id, bucket]) => {
    const presentation = categoryPresentation(id);
    return rowFromBucket(id, presentation.label, PULSE_CATEGORY_COPY[id], bucket, totalActions, { category: id });
  }));

  const platformRows = rankRows([...platforms.entries()].map(([id, bucket]) => {
    const presentation = PULSE_PLATFORM_COPY[id];
    return rowFromBucket(id, presentation.label, presentation.description, bucket, totalActions, { logo: presentation.logo });
  }));

  return sanitizePulseSnapshot({ source: "live", totalActions, categories: categoryRows, platforms: platformRows });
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
  if (snapshot.source !== "live" || snapshot.totalActions < 1) return emptyPulseSnapshot();
  return {
    source: "live",
    totalActions: snapshot.totalActions,
    categories: snapshot.categories.map(sanitizeRow),
    platforms: snapshot.platforms.map(sanitizeRow),
  };
}

export function pulseSnapshotContainsPrivateData(snapshot: PulseSnapshot, needles: string[]) {
  const payload = JSON.stringify(snapshot);
  return needles.some(needle => needle && payload.includes(needle));
}

export function pulsePublicKeys() {
  return { snapshot: ["source", "totalActions", "categories", "platforms"], row: [...ROW_KEYS], privateFields: [...PRIVATE_FIELD_NAMES] };
}
