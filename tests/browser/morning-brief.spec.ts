import { expect, test } from "@playwright/test";
import { reportingWorkspace } from "./reporting-workspace";

test("empty feeds keep the setup state and skip the morning brief", async ({ page }) => {
  await page.goto("/feed?workspaceId=browser-empty");
  await expect(page.getByRole("heading", { name: "Connect an agent" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Morning brief" })).toHaveCount(0);
});

test("the morning brief groups open items, clears them, and undoes triage", async ({ page, baseURL }, testInfo) => {
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, "Morning brief " + testInfo.project.name);
  const reports = [
    { verb: "Asked", summary: "Need approval to refund the customer.", category: "finance", status: "pending", attention: "needs_you", system: "Stripe", externalId: "brief-needs", url: "https://example.test/refund" },
    { verb: "Sent", summary: "Failed to send the launch note.", category: "communication", status: "failed", system: "Email", externalId: "brief-failed" },
    { verb: "Submitted", summary: "Submitted the listing for marketplace review.", category: "other", status: "pending", system: "Marketplace", externalId: "brief-wait" },
    { verb: "Pushed", summary: "Pushed the overnight fix.", category: "code", status: "completed", system: "GitHub", externalId: "brief-done", value: 18.25, currency: "USD" },
  ];
  for (const report of reports) {
    const response = await page.request.post("/api/actions", { headers, data: { agentName: "Brief agent", ...report } });
    expect(response.status()).toBe(201);
  }

  await page.goto("/feed?workspaceId=" + workspaceId);
  const brief = page.getByRole("region", { name: "Morning brief" });
  await expect(brief.getByRole("heading", { name: "Needs you" })).toBeVisible();
  await expect(brief.getByRole("heading", { name: "Failed" })).toBeVisible();
  await expect(brief.getByRole("heading", { name: "Waiting elsewhere" })).toBeVisible();
  await expect(brief.getByRole("heading", { name: "Done" })).toBeVisible();
  await expect(brief.getByText("Need approval to refund the customer.")).toBeVisible();
  await expect(brief.getByRole("link", { name: "Open receipt" })).toHaveAttribute("href", "https://example.test/refund");
  await expect(brief.getByText("Reported amounts: $18.25")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open items" })).toBeVisible();

  const needs = brief.locator(".morning-brief-item").filter({ hasText: "Need approval to refund the customer." });
  await needs.getByRole("button", { name: "Resolve" }).click();
  await expect(needs.getByText("resolved")).toBeVisible();
  await expect(needs.getByRole("button", { name: "Undo" })).toBeVisible();
  await page.getByRole("link", { name: "Open items" }).click();
  await expect(page.locator(".timeline-event").filter({ hasText: "Need approval to refund the customer." })).toHaveCount(0);
  await page.goto("/feed?workspaceId=" + workspaceId);
  await brief.locator(".morning-brief-item").filter({ hasText: "Need approval to refund the customer." }).getByRole("button", { name: "Undo" }).click();
  await expect(brief.locator(".morning-brief-item").filter({ hasText: "Need approval to refund the customer." }).getByRole("button", { name: "Resolve" })).toBeVisible();
  await expect(page.locator(".timeline-event").filter({ hasText: "Failed to send the launch note." })).toBeVisible();
});
