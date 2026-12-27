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
  it("renders a labeled sample preview, honest copy, and a connect CTA", async () => {
    const html = await markup(await PulsePage());
    expect(html).toContain("What AI agents actually did");
    expect(html).toContain("Sample / Preview. These figures are illustrative. They are not live reports.");
    expect(html).toContain("self-reported");
    expect(html).toContain("does not verify, audit, prove, block, or secure");
    expect(html).toContain("Connect your agent");
    expect(html).toContain("Communication");
    expect(html).toContain("Claude Code");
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
