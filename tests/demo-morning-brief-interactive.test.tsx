/** @vitest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demoMorningBrief } from "@/lib/demo-feed";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

import { MorningBrief } from "@/components/morning-brief";

describe("MorningBrief demoMode interactions", () => {
  let root: Root | undefined;
  let host: HTMLDivElement | undefined;

  afterEach(() => {
    act(() => { root?.unmount(); });
    host?.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("resolves, undoes, and pauses locally without calling triage or watch APIs", async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error("demo brief must not fetch")));
    vi.stubGlobal("fetch", fetchMock);

    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(<MorningBrief brief={demoMorningBrief()} workspaceId="sample" queryString="" demoMode basePath="/demo" />);
    });

    const failed = [...host.querySelectorAll(".morning-brief-item")].find(item => item.textContent?.includes("Sent the signed contract to legal."));
    expect(failed).toBeTruthy();
    const resolve = [...failed!.querySelectorAll("button")].find(button => button.textContent === "Resolve");
    await act(async () => { resolve!.click(); });
    expect(failed!.textContent).toContain("resolved");
    const undo = [...failed!.querySelectorAll("button")].find(button => button.textContent === "Undo");
    await act(async () => { undo!.click(); });
    expect([...failed!.querySelectorAll("button")].some(button => button.textContent === "Resolve")).toBe(true);
    const dismiss = [...failed!.querySelectorAll("button")].find(button => button.textContent === "Dismiss");
    await act(async () => { dismiss!.click(); });
    expect(failed!.textContent).toContain("dismissed");
    const undoDismiss = [...failed!.querySelectorAll("button")].find(button => button.textContent === "Undo");
    await act(async () => { undoDismiss!.click(); });

    const pause = [...host.querySelectorAll("button")].find(button => button.textContent === "Pause watch");
    await act(async () => { pause!.click(); });
    expect(host.textContent).not.toContain("Nightly backup bot hasn't reported");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
