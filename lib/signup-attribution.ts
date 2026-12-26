// Pure first-touch parsing. No database and no Next.js imports, so proxy can load it.

export const SIGNUP_ATTRIBUTION_COOKIE = "monologue-source";
export const SIGNUP_ATTRIBUTION_MAX_AGE = 60 * 60 * 24 * 30;

const DIRECT_SOURCE = "direct";
const UNKNOWN_SOURCE = "unknown";
const TOKEN = /^[a-z0-9](?:[a-z0-9.-]{0,99})$/;

const SOURCE_ALIASES: Record<string, string> = {
  x: "x",
  twitter: "x",
  "t.co": "x",
  "x.com": "x",
  "twitter.com": "x",
  reddit: "reddit",
  "reddit.com": "reddit",
  hn: "hackernews",
  hackernews: "hackernews",
  "hacker-news": "hackernews",
  showhn: "hackernews",
  "show-hn": "hackernews",
  "news.ycombinator.com": "hackernews",
  producthunt: "producthunt",
  "product-hunt": "producthunt",
  "producthunt.com": "producthunt",
  share: "share",
};

const REFERRER_ROOTS: Array<{ source: string; roots: string[] }> = [
  { source: "x", roots: ["x.com", "twitter.com", "t.co"] },
  { source: "reddit", roots: ["reddit.com"] },
  { source: "hackernews", roots: ["news.ycombinator.com"] },
  { source: "producthunt", roots: ["producthunt.com"] },
];

export type SignupTouch = {
  source: string;
  medium: string | null;
  campaign: string | null;
  referrerHost: string | null;
};

export type LandingRequest = {
  method: string;
  url: string;
  referrer: string | null;
  cookieHeader: string | null;
  fetchDest: string | null;
  fetchMode: string | null;
  purpose: string | null;
  prefetch: boolean;
  rsc: boolean;
};

function normalizeToken(value: string, maxLength: number) {
  const token = value.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/^-+|-+$/g, "");
  if (!token || token.length > maxLength || !TOKEN.test(token)) return null;
  if (token.includes("..") || token.startsWith(".") || token.endsWith(".") || token.endsWith("-")) return null;
  return token;
}

function normalizeLabel(value: string | null) {
  if (!value) return null;
  return normalizeToken(value, 64);
}

export function reportSource(value: string | null | undefined) {
  const token = normalizeToken(value ?? "", 100);
  if (!token) return UNKNOWN_SOURCE;
  if (token === DIRECT_SOURCE || token === UNKNOWN_SOURCE) return token;
  return SOURCE_ALIASES[token] ?? token;
}

function labeledSource(value: string | null) {
  if (!value?.trim()) return null;
  const source = reportSource(value);
  return source === UNKNOWN_SOURCE ? null : source;
}

function stripWww(host: string) {
  return host.startsWith("www.") ? host.slice(4) : host;
}

function isHostname(host: string) {
  if (!host || host.length > 253 || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
  const labels = host.split(".");
  if (labels.length < 2) return false;
  return labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

function hostMatches(host: string, root: string) {
  return host === root || host.endsWith(`.${root}`);
}

function externalReferrerHost(referrer: string | null, pageHost: string) {
  if (!referrer) return null;
  let parsed: URL;
  try {
    parsed = new URL(referrer);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const host = stripWww(parsed.hostname.toLowerCase().replace(/\.$/, ""));
  const page = stripWww(pageHost.toLowerCase().replace(/\.$/, ""));
  if (!isHostname(host) || host.endsWith(".local") || host.endsWith(".localhost") || host.endsWith(".internal")) return null;
  if (host === page || host === "monologue.events" || host.endsWith(".monologue.events") || hostMatches(host, "accounts.google.com")) return null;
  return host;
}

function storedReferrerHost(value: unknown) {
  if (typeof value !== "string") return null;
  const host = stripWww(value.trim().toLowerCase().replace(/\.$/, ""));
  if (!isHostname(host) || host.endsWith(".local") || host.endsWith(".localhost") || host.endsWith(".internal")) return null;
  if (host === "monologue.events" || host.endsWith(".monologue.events") || hostMatches(host, "accounts.google.com")) return null;
  return host;
}

function sourceFromReferrer(host: string) {
  for (const entry of REFERRER_ROOTS) {
    if (entry.roots.some((root) => hostMatches(host, root))) return entry.source;
  }
  return host.length <= 100 ? host : "referral";
}

function firstParam(url: URL, name: string) {
  for (const [key, value] of url.searchParams) {
    if (key.toLowerCase() === name && value.trim()) return value;
  }
  return null;
}

function landingCampaign(url: URL, source: string | null) {
  const campaign = normalizeLabel(firstParam(url, "utm_campaign"));
  if (campaign || source !== "share") return campaign;
  return normalizeLabel(firstParam(url, "utm_content"));
}

export function resolveLanding(url: URL, referrer: string | null): SignupTouch {
  const utmSource = firstParam(url, "utm_source");
  const medium = normalizeLabel(firstParam(url, "utm_medium"));
  const referrerHost = externalReferrerHost(referrer, url.hostname);
  const utm = labeledSource(utmSource);
  const ref = labeledSource(firstParam(url, "ref"));
  const explicit = utm ?? ref;
  const campaign = landingCampaign(url, explicit);
  if (explicit) {
    return {
      source: explicit,
      medium: medium ?? (utm ? null : "referral"),
      campaign,
      referrerHost,
    };
  }
  if (referrerHost) {
    return { source: sourceFromReferrer(referrerHost), medium: medium ?? "referral", campaign, referrerHost };
  }
  const attempted = [utmSource, firstParam(url, "ref"), firstParam(url, "utm_medium"), firstParam(url, "utm_campaign")]
    .some((value) => value?.trim());
  if (attempted) return { source: UNKNOWN_SOURCE, medium, campaign, referrerHost: null };
  return { source: DIRECT_SOURCE, medium: "none", campaign: null, referrerHost: null };
}

export function encodeSignupTouch(touch: SignupTouch) {
  return Buffer.from(JSON.stringify({
    s: touch.source,
    m: touch.medium,
    c: touch.campaign,
    r: touch.referrerHost,
  }), "utf8").toString("base64url");
}

export function decodeSignupTouch(value: string | null | undefined): SignupTouch | null {
  if (!value || value.length > 512) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.s !== "string" || normalizeToken(record.s, 100) === null) return null;
  const source = reportSource(record.s);
  const medium = typeof record.m === "string" ? normalizeLabel(record.m) : null;
  const campaign = typeof record.c === "string" ? normalizeLabel(record.c) : null;
  const referrerHost = storedReferrerHost(record.r);
  if (source === DIRECT_SOURCE) return { source, medium: "none", campaign: null, referrerHost: null };
  return { source, medium, campaign, referrerHost };
}

export function readCookie(header: string | null, name: string) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq <= 0 || trimmed.slice(0, eq) !== name) continue;
    const raw = trimmed.slice(eq + 1);
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

export function attributionFromCookieHeader(cookieHeader: string | null) {
  return decodeSignupTouch(readCookie(cookieHeader, SIGNUP_ATTRIBUTION_COOKIE));
}

function isPagePath(pathname: string) {
  if (pathname.startsWith("/api") || pathname.startsWith("/mcp") || pathname.startsWith("/oauth") || pathname.startsWith("/.well-known") || pathname.startsWith("/_next")) return false;
  return !/\.[a-z0-9]+$/i.test(pathname);
}

export function landingDecision(request: LandingRequest): { touch: SignupTouch | null } {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return { touch: null };
  }
  const method = request.method.toUpperCase();
  const document = (method === "GET" || method === "HEAD")
    && isPagePath(url.pathname)
    && !request.prefetch
    && !request.rsc
    && !(request.purpose && /prefetch/i.test(request.purpose))
    && (!request.fetchDest || request.fetchDest === "document")
    && (!request.fetchMode || request.fetchMode === "navigate");
  if (!document || attributionFromCookieHeader(request.cookieHeader)) return { touch: null };
  return { touch: resolveLanding(url, request.referrer) };
}

export function cookieHeaderFromAuthContext(context: unknown) {
  if (!context || typeof context !== "object") return null;
  const carrier = context as {
    request?: { headers?: { get?: (name: string) => string | null } } | null;
    headers?: { get?: (name: string) => string | null } | null;
  };
  return carrier.request?.headers?.get?.("cookie") || carrier.headers?.get?.("cookie") || null;
}
