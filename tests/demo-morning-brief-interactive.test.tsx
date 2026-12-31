/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoMorningBrief } from "@/lib/demo-feed";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, "aria-label": label }: { href: string; children: React.ReactNode; "aria-label"?: string }) =>
    <a href={href} aria-label={label}>{children}</a>,
}));

import { MorningBrief } from "@/components/morning-brief";

describe("MorningBrief demoMode interactions", () => {
  let root: Root | undefined;
  let host: HTMLDivElement | undefined;

  afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    host = undefined;
    root = undefined;
    window.localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function mount() {
    host ??= document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(<MorningBrief brief={demoMorningBrief()} workspaceId="sample" queryString="" demoMode basePath="/demo" />);
    });
    return host;
  }

  function button(parent: ParentNode, label: string) {
    return [...parent.querySelectorAll("button")].find(element => element.textContent === label)!;
  }

  it("uses one named link for both the agent and the completed count", async () => {
    const page = await mount();
    const link = page.querySelector<HTMLAnchorElement>('a[aria-label="Filter timeline to Casey · Coding agent: 2 completed"]')!;
    const click = vi.fn((event: MouseEvent) => event.preventDefault());
    link.addEventListener("click", click);
    const [agent, count] = link.querySelectorAll("span");
    expect(count.textContent).toBe("2 completed");
    agent.click();
    count.click();
    expect(click).toHaveBeenCalledTimes(2);
    expect(link.getAttribute("href")).toBe("/demo?agent=Casey+%C2%B7+Coding+agent#timeline");
  });

  it("clears demo rows and sections across remounts without calling triage or watch APIs", async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error("demo brief must not fetch")));
    vi.stubGlobal("fetch", fetchMock);

    const brief = demoMorningBrief();
    const page = await mount();
    const failed = [...page.querySelectorAll(".morning-brief-item")].find(item => item.textContent?.includes(brief.failed[0].summary))!;
    await act(async () => { button(failed, "Clear").click(); });
    expect(page.textContent).not.toContain(brief.failed[0].summary);

    const waiting = [...page.querySelectorAll(".morning-brief-group")].find(section => section.querySelector("h3")?.textContent === "Waiting elsewhere")!;
    await act(async () => { button(waiting, "Clear all").click(); });
    expect(page.textContent).not.toContain("Waiting elsewhere");

    await act(async () => { button(page, "Pause watch").click(); });
    expect(page.textContent).not.toContain("Nightly backup bot hasn't reported");

    act(() => { root!.unmount(); });
    await mount();
    expect(page.textContent).not.toContain(brief.failed[0].summary);
    expect(page.textContent).not.toContain("Waiting elsewhere");
    expect(page.textContent).toContain("Nightly backup bot hasn't reported");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still clears demo items when browser storage is blocked", async () => {
    const page = await mount();
    const failed = demoMorningBrief().failed[0];
    const row = [...page.querySelectorAll(".morning-brief-item")].find(item => item.textContent?.includes(failed.summary))!;
    const storage = vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new Error("Storage blocked"); });
    try {
      await act(async () => { button(row, "Clear").click(); });
      expect(page.textContent).not.toContain(failed.summary);
      expect(page.querySelector('[role="status"]')?.textContent).toContain("This browser blocked saving it");
    } finally {
      storage.mockRestore();
    }
  });
});
