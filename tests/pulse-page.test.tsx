import { renderToReadableStream } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { emptyPulseSnapshot, pulseSnapshotFromFacts, type PulseSnapshot } from "@/lib/pulse";
import { PUBLIC_SITE_URL } from "@/lib/distribution-content";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

const snapshot = vi.hoisted(() => ({ current: { source: "empty", totalActions: 0, categories: [], platforms: [] } as PulseSnapshot }));
vi.mock("server-only", () => ({}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn }));
vi.mock("@/lib/pulse-query", () => ({ getPulseSnapshot: async () => snapshot.current }));
vi.mock("@/lib/db", () => ({ db: {} }));

import PulsePage, { metadata } from "@/app/(marketing)/pulse/page";
import { SiteFooter } from "@/components/site-footer";

async function markup(node: ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

afterEach(() => {
  snapshot.current = emptyPulseSnapshot();
  vi.unstubAllEnvs();
});

describe("public pulse page", () => {
  it("renders live anonymized totals when reported actions exist", async () => {
    snapshot.current = pulseSnapshotFromFacts([
      { category: "communication", status: "completed", platform: "Claude Code", system: "LinkedIn", objectType: "direct_message", count: 5 },
      { category: "communication", status: "completed", platform: "Claude Code", system: "LinkedIn", objectType: "SECRET_OBJECT_TYPE", count: 2 },
      { category: "social", status: "completed", platform: "Claude Code", count: 1 },
      { category: "code", status: "failed", platform: "Codex", count: 2 },
      { category: "calendar", status: "pending", platform: "Jane Custom Platform", count: 1 },
    ]);
    const html = await markup(await PulsePage());
    expect(html).toContain("What AI agents actually did");
    expect(html).toContain("Live reports");
    expect(html).toContain("What agents are reporting LIVE right now. Real anonymized totals from connected agents, updated hourly.");
    expect(html).toContain("11");
    expect(html).toContain("reported actions");
    expect(html).toContain("Share of live reported actions");
    expect(html).not.toContain("Sample / Preview");
    expect(html).not.toContain("illustrative sample data");
    expect(html).toContain("Methodology &amp; privacy");
    expect(html).toContain("does not verify, audit, prove, block, or secure");
    expect(html).toContain("Share of actions");
    expect(html).toContain("of actions");
    expect(html).not.toContain("% of actions");
    expect(html).toContain("failed");
    expect(html).toContain("Connect your agent");
    expect(html).toContain('href="/demo"');
    expect(html).toContain("Communication");
    expect(html).toContain("Social media");
    expect(html).not.toContain("LinkedIn");
    expect(html).not.toContain("objectType");
    expect(html).not.toContain("direct_message");
    expect(html).toContain("Other agents");
    expect(html).not.toContain("Jane Custom Platform");
    expect(html).not.toContain("SECRET_");
  });

  it("shows an empty state instead of sample numbers when there are no actions", async () => {
    const html = await markup(await PulsePage());
    expect(html).toContain("No reported actions yet");
    expect(html).toContain("never fills the gap with sample numbers");
    expect(html).toContain("Public pulse");
    expect(html).not.toContain("Live reports");
    expect(html).not.toContain("What agents are reporting LIVE right now");
    expect(html).not.toContain("Sample / Preview");
    expect(html).not.toContain("24%");
    expect(html).toContain("Methodology &amp; privacy");
  });

  it("sends cloud visitors to sign-in from the connect CTA", async () => {
    vi.stubEnv("MONOLOGUE_MODE", "cloud");
    const html = await markup(await PulsePage());
    expect(html).toContain('href="/sign-in"');
  });

  it("is indexable, linked from the footer, and listed in the sitemap", async () => {
    expect(metadata.title).toBe("What AI agents actually did — Monologue Agent Feed");
    expect(metadata.alternates).toMatchObject({ canonical: "/pulse" });
    expect(metadata.openGraph).toMatchObject({ url: "/pulse" });
    expect(sitemap().map(({ url }) => url)).toContain(`${PUBLIC_SITE_URL}/pulse`);
    const rules = robots().rules;
    const disallow = Array.isArray(rules) ? rules.flatMap(rule => rule.disallow ?? []) : rules.disallow ?? [];
    expect(disallow).not.toContain("/pulse");
    const footer = await markup(<SiteFooter />);
    expect(footer).toContain('href="/pulse"');
  });
});
