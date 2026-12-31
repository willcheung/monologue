import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { demoMorningBrief } from "@/lib/demo-feed";
import { groupMorningBrief } from "@/lib/morning-brief";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

import { MorningBrief } from "@/components/morning-brief";
import { ActionCard } from "@/components/action-card";

describe("MorningBrief reported amounts", () => {
  it("omits an unpriced count from totals and displays it as a plain number on the timeline", () => {
    const action = {
      id: "count", agentName: "Codex", summary: "Updated database rows", category: "data", status: "completed",
      system: "Database", project: null, metadata: null, occurredAt: "2026-12-20T08:00:00Z", value: 79, currency: null,
    };
    const brief = groupMorningBrief({
      since: new Date("2026-12-19T18:00:00Z"), timeZone: "UTC", openItems: [], completed: [], amounts: [action],
    });
    const briefHtml = renderToStaticMarkup(<MorningBrief brief={brief} workspaceId="test" queryString="" />);
    const cardHtml = renderToStaticMarkup(<ActionCard action={action} />);
    expect(brief.reportedAmounts).toEqual([]);
    expect(briefHtml).not.toContain("Reported amounts");
    expect(briefHtml).not.toContain("$79.00");
    expect(cardHtml).toContain('<span class="amount">79</span>');
    expect(cardHtml).not.toContain("$79.00");
  });
});

describe("MorningBrief demoMode", () => {
  it("renders sample failed, pending, and silent-agent items with demo action links", () => {
    const html = renderToStaticMarkup(
      <MorningBrief brief={demoMorningBrief()} workspaceId="sample" queryString="" demoMode basePath="/demo" />,
    );
    expect(html).toContain('aria-label="Morning brief"');
    expect(html).toContain("Sent the signed contract to legal.");
    expect(html).toContain("Requested review on the empty-state pull request.");
    expect(html).toContain("Nightly backup bot hasn&#x27;t reported");
    expect(html).toContain("A missing report can be a false alarm if the agent ran without reporting.");
    expect(html).not.toMatch(/didn(?:'|&#x27;)t run/);
    expect(html).toContain('href="/demo?action=demo-ivy-contract"');
    expect(html).toContain('href="/demo?action=demo-casey-review"');
    expect(html).toContain(">Clear</button>");
    expect(html).toContain(">Clear all</button>");
    expect(html).not.toMatch(/>Sent the signed contract to legal\.<\/a>/);
    expect(html).toContain(">Pause watch</button>");
    expect(html).not.toContain("/api/actions/");
    expect(html).not.toContain("/feed?");
  });
});
