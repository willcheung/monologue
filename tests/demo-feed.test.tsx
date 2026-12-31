import { readFileSync } from "node:fs";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { DEMO_FEED_ACTIONS, demoAction, demoMorningBrief } from "@/lib/demo-feed";
import { PUBLIC_SITE_URL } from "@/lib/distribution-content";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

const touched = vi.hoisted(() => ({ session: vi.fn(), workspace: vi.fn(), database: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
  notFound: () => { throw new Error("not-found"); },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: (...args: unknown[]) => touched.session(...args) } } }));
vi.mock("@/lib/workspace", () => ({ getWorkspaceContext: (...args: unknown[]) => touched.workspace(...args) }));
vi.mock("@/lib/db", () => ({
  db: new Proxy({}, { get(_target, property) { touched.database(property); throw new Error(`demo read the database: ${String(property)}`); } }),
}));

import DemoPage, { metadata } from "@/app/(marketing)/demo/page";
import MarketingPage from "@/app/(marketing)/page";

async function markup(node: ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("Public sample feed", () => {
  it("renders the real feed from the fixture without a session or a database read", async () => {
    const html = await markup(await DemoPage({ searchParams: Promise.resolve({}) }));
    expect(touched.session).not.toHaveBeenCalled();
    expect(touched.workspace).not.toHaveBeenCalled();
    expect(touched.database).not.toHaveBeenCalled();
    expect(html).toContain("This is sample data. No real workspace is shown.");
    expect(html).toContain("Open your feed");
    expect(html).toContain('href="/feed"');
    expect(html).toContain("Casey · Coding agent");
    expect(html).toContain("Sam · Scheduler");
    expect(html).toContain("Ivy · Email assistant");
    expect(html).toContain("status-failed");
    expect(html).toContain("status-pending");
    expect(html).not.toContain("status-completed");
    expect(html).not.toContain("Live feed");
    expect(html).toContain("maxRetries = 1");
    expect(html).toContain("Tuesday · 10:00 AM");
    expect(html).toContain('href="/demo?action=demo-casey-push"');
    expect(html).toContain('aria-label="Morning brief"');
    expect(html).toContain("Nightly backup bot hasn&#x27;t reported");
    expect(html).not.toMatch(/didn(?:'|&#x27;)t run/);
    expect(html).toContain("Sent the signed contract to legal.");
    expect(html).toContain("Deployed the billing retry fix.");
    expect(html).toContain("Moved the vendor call off the standup.");
    expect(html).toContain("Requested review on the empty-state pull request.");
    expect(html).toContain("Held the studio for Friday&#x27;s demo.");
    expect(html).toContain("Queued tomorrow&#x27;s design-partner follow-up.");
    const bannerAt = html.indexOf('class="demo-banner"');
    const briefAt = html.indexOf('aria-label="Morning brief"');
    const feedAt = html.indexOf('aria-label="Agent actions"');
    const readbackAt = html.indexOf('id="demo-readback"');
    expect(bannerAt).toBeGreaterThan(-1);
    expect(bannerAt).toBeLessThan(briefAt);
    expect(briefAt).toBeLessThan(feedAt);
    expect(feedAt).toBeLessThan(readbackAt);
    const readback = html.slice(readbackAt);
    expect(readback).toContain("Ask any connected agent what happened.");
    expect(readback).toContain("What did my agents do on March 18?");
    expect(readback).toContain("Answered from the reports above.");
    expect(readback).toContain("Moved the vendor call off the standup");
    expect(readback).toContain("Deployed the billing retry fix");
    expect(readback).toContain("Sent the signed contract to legal");
    expect(readback).not.toContain("primary-button");
    expect(readback).not.toContain("health check");
    expect(readback).not.toContain("maxRetries");
    expect(readback).not.toContain("9:30");
    expect(readback).not.toContain("mail service");
  });

  it("offers sign-up in cloud mode without checking a session", async () => {
    vi.stubEnv("MONOLOGUE_MODE", "cloud");
    const html = await markup(await DemoPage({ searchParams: Promise.resolve({}) }));
    expect(touched.session).not.toHaveBeenCalled();
    expect(touched.workspace).not.toHaveBeenCalled();
    expect(touched.database).not.toHaveBeenCalled();
    expect(html).toContain('class="demo-banner"');
    expect(html).toContain(">Sign up<");
    expect(html).toContain('href="/sign-in"');
  });

  it("uses the sample agent query to show only completed actions and offer a reset", async () => {
    const html = await markup(await DemoPage({ searchParams: Promise.resolve({ agent: "Casey · Coding agent" }) }));
    const timeline = html.slice(html.indexOf('id="timeline"'));
    expect(timeline).toContain("Casey · Coding agent · 2 completed");
    expect(timeline).toContain("action=demo-casey-push");
    expect(timeline).not.toContain("action=demo-casey-deploy");
    expect(timeline).not.toContain("action=demo-sam-booked");
    expect(timeline).toContain('href="/demo#timeline">Clear filter');
    expect(touched.database).not.toHaveBeenCalled();
  });

  it("opens only fixture actions and ignores ids that could belong to a workspace", async () => {
    const detail = await markup(await DemoPage({ searchParams: Promise.resolve({ action: "demo-casey-deploy" }) }));
    expect(detail).toContain('role="dialog"');
    expect(detail).toContain("The build finished, then the health check failed.");
    expect(detail).toContain('href="/demo"');
    const ignored = await markup(await DemoPage({ searchParams: Promise.resolve({ action: "clh0realaction", workspaceId: "customer-workspace", search: "secret" }) }));
    expect(ignored).not.toContain('role="dialog"');
    expect(ignored).not.toContain("customer-workspace");
    expect(ignored).not.toContain("secret");
    expect(ignored).toContain("12 actions");
    expect(touched.database).not.toHaveBeenCalled();
    expect(touched.session).not.toHaveBeenCalled();
  });

  it("keeps the sample day read-only and gives every agent a mix of outcomes", () => {
    const names = ["Casey · Coding agent", "Sam · Scheduler", "Ivy · Email assistant"];
    expect(new Set(DEMO_FEED_ACTIONS.map(action => action.occurredAt.toISOString().slice(0, 10)))).toEqual(new Set(["2026-03-18"]));
    for (const name of names) {
      const statuses = DEMO_FEED_ACTIONS.filter(action => action.agentName === name).map(action => action.status).sort();
      expect(statuses).toEqual(expect.arrayContaining(["completed", "pending", "failed"]));
    }
    expect(demoAction("demo-ivy-followup")?.status).toBe("pending");
    expect(demoAction("customer-row")).toBeUndefined();
    const brief = demoMorningBrief();
    expect(brief.failed).toHaveLength(3);
    expect(brief.waiting).toHaveLength(3);
    expect(brief.hasntReported).toHaveLength(1);
    expect(brief.hasntReported[0]?.agentName).toBe("Nightly backup bot");
    expect(brief.hasntReported[0]?.message).toMatch(/hasn't reported/);
    expect(brief.hasntReported[0]?.message).not.toMatch(/didn't run/);
    for (const file of ["app/(marketing)/demo/page.tsx", "lib/demo-feed.ts", "lib/demo-readback.ts", "components/feed-readback.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source).not.toMatch(/@\/lib\/(db|auth|workspace|actions|feed-page)/);
      expect(source).not.toMatch(/\b(findMany|findFirst|findUnique|\$queryRaw|getSession|getWorkspaceContext)\b/);
    }
  });

  it("is indexable and linked from the homepage hero", async () => {
    expect(metadata.title).toBe("Demo feed — Monologue Agent Feed");
    expect(metadata.description).toMatch(/sample Monologue Agent Feed/i);
    expect(metadata.robots).toEqual({ index: true, follow: true });
    expect(metadata.alternates).toMatchObject({ canonical: "/demo" });
    expect(sitemap().map(({ url }) => url)).toContain(`${PUBLIC_SITE_URL}/demo`);
    const rules = robots().rules;
    const disallow = Array.isArray(rules) ? rules.flatMap(rule => rule.disallow ?? []) : rules.disallow ?? [];
    expect(disallow).not.toContain("/demo");
    const html = await markup(await MarketingPage());
    expect(html).toContain('href="/demo"');
    expect(html).toContain("See a demo feed");
    expect(html).not.toContain("What agents are reporting LIVE right now");
    expect(html).not.toContain("Sample / Preview");
    expect(html).toContain("A record of &quot;done&quot;.");
    expect(html).not.toContain("A record of what changed.");
    expect(html).toContain("Track what your AI agents");
    expect(html).toMatch(/agents <em class="rotating-action"[^>]*>did\.<\/em>/);
    expect(html).not.toMatch(/agents <em class="rotating-action"[^>]*>sent\.<\/em>/);
    const steps = html.slice(html.indexOf('id="how-it-works"'));
    const startedAt = steps.indexOf("Get started");
    const readbackAt = steps.indexOf('id="home-readback"');
    expect(startedAt).toBeGreaterThan(-1);
    expect(readbackAt).toBeGreaterThan(startedAt);
    const readback = steps.slice(readbackAt, steps.indexOf("</section>", readbackAt));
    expect(readback).toContain("Ask any connected agent what happened.");
    expect(readback).toContain("What did my agents do on March 18?");
    expect(readback).toContain("Answered from the");
    expect(readback).toContain("sample feed");
    expect(readback).toContain("Sam, Ivy, and Casey reported 12 actions");
    expect(readback).not.toContain("primary-button");
    expect(readback).not.toContain("health check");
    expect(readback).not.toContain("maxRetries");
    expect(readback).not.toContain("9:30");
    expect(touched.session).not.toHaveBeenCalled();
  });
});
