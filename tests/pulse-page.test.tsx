import { renderToReadableStream } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { samplePulseSnapshot } from "@/lib/pulse";
import { PUBLIC_SITE_URL } from "@/lib/distribution-content";
import sitemap from "@/app/sitemap";
import robots from "@/app/robots";

vi.mock("server-only", () => ({}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn }));
vi.mock("@/lib/pulse-query", () => ({ getPulseSnapshot: async () => samplePulseSnapshot() }));
vi.mock("@/lib/db", () => ({ db: {} }));

import PulsePage, { metadata } from "@/app/(marketing)/pulse/page";
import { SiteFooter } from "@/components/site-footer";

async function markup(node: ReactNode) {
  const stream = await renderToReadableStream(node);
  await stream.allReady;
  return new Response(stream).text();
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("public pulse page", () => {
  it("renders a labeled sample preview, stranger-friendly copy, and top CTAs", async () => {
    const html = await markup(await PulsePage());
    expect(html).toContain("What AI agents actually did");
    expect(html).toContain("A public snapshot of what AI agents are reporting across Monologue.");
    expect(html).toContain("illustrative sample data until at least");
    expect(html).toContain("workspaces and");
    expect(html).toContain("reported actions are reached");
    expect(html).not.toContain("Every figure comes from actions agents chose to report.");
    expect(html).toContain("Methodology &amp; privacy");
    expect(html).toContain("does not verify, audit, prove, block, or secure");
    expect(html).toContain("% of actions");
    expect(html).toContain("pending or waiting actions make up the rest");
    expect(html).toContain("Connect your agent");
    expect(html).toContain('href="/demo"');
    expect(html).toContain("See a demo feed");
    expect(html).toContain("Communication");
    expect(html).toContain("Claude Code");
    expect(html).toContain(">CH<");
    expect(html).toContain(">OA<");
    expect(html).not.toContain("SECRET_");
    expect(html).not.toContain("Jane Private Bot");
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
