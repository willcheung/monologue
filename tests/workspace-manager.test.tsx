import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
import { WorkspaceManager } from "@/components/workspace-manager";
import { workspaceLabels } from "@/lib/workspace-labels";

describe("workspace membership UI", () => {
  it("keeps Personal distinct and falls back to full IDs for matching suffixes", () => {
    const labels = workspaceLabels([
      { id: "home", kind: "personal", name: "Existing feed" },
      { id: "studio-038721", kind: "shared", name: "Personal" },
      { id: "first-123456", kind: "shared", name: "Design studio" },
      { id: "other-123456", kind: "shared", name: "Design  studio" },
      { id: "independent", kind: "shared", name: "New team" },
    ]);
    expect(labels.get("home")).toBe("Personal");
    expect(labels.get("studio-038721")).toBe("Personal · …038721");
    expect(labels.get("first-123456")).toBe("Design studio · first-123456");
    expect(labels.get("other-123456")).toBe("Design  studio · other-123456");
    expect(labels.get("independent")).toBe("New team");
  });

  it("shows the three-person cap and disables invitations when all places are reserved, including legacy plans", () => {
    const html = renderToStaticMarkup(<WorkspaceManager workspace={{ id: "fixture", name: "Test team", kind: "shared", plan: "plus" }} members={[{ userId: "owner", role: "owner", name: "Owner", email: "owner@example.test" }]} invitations={[{ id: "a", email: "first@example.test" }, { id: "b", email: "second@example.test" }]} owner reservedSeats={3} />);
    expect(html).toContain("3 / 3 seats · Free");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Invite teammate<\/button>/);
    expect(html).toContain("All three places are reserved");
    expect(html).toContain("including the owner");
    expect(html).toContain("Pending invitations reserve a place");
  });
});
