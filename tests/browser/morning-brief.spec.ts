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

async function expectActionLabelOnOneLine(button: import("@playwright/test").Locator) {
  await expect(button).toBeVisible();
  const layout = await button.evaluate(element => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const lineTops = new Set([...range.getClientRects()].map(rect => Math.round(rect.top)));
    const box = element.getBoundingClientRect();
    return { lines: lineTops.size, width: box.width, height: box.height, whiteSpace: getComputedStyle(element).whiteSpace };
  });
  expect(layout.whiteSpace).toBe("nowrap");
  expect(layout.lines).toBe(1);
  expect(layout.width).toBeGreaterThan(layout.height);
}

test("resolved morning brief actions keep Undo on one line beside long summaries", async ({ page, baseURL }, testInfo) => {
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, "Brief undo layout " + testInfo.project.name);
  const summary = "Failed to send the launch note to every customer on the waitlist after the payment provider timed out twice.";
  const created = await page.request.post("/api/actions", {
    headers, data: { agentName: "Brief agent", verb: "Sent", summary, category: "communication", status: "failed", system: "Email", externalId: "brief-undo-layout" },
  });
  expect(created.status()).toBe(201);

  await page.goto("/feed?workspaceId=" + workspaceId);
  const brief = page.getByRole("region", { name: "Morning brief" });
  const failed = brief.locator(".morning-brief-item").filter({ hasText: summary });
  await expect(failed.getByRole("button", { name: "Resolve" })).toBeVisible();

  for (const width of testInfo.project.name === "mobile" ? [390, 320] : [1280, 800, 761]) {
    await page.setViewportSize({ width, height: 900 });
    await expectActionLabelOnOneLine(failed.getByRole("button", { name: "Resolve" }));
    await expectActionLabelOnOneLine(failed.getByRole("button", { name: "Dismiss" }));
  }

  await failed.getByRole("button", { name: "Resolve" }).click();
  await expect(failed.getByText("resolved")).toBeVisible();
  const undo = failed.getByRole("button", { name: "Undo" });
  for (const width of testInfo.project.name === "mobile" ? [390, 320] : [1280, 800, 761]) {
    await page.setViewportSize({ width, height: 900 });
    await expectActionLabelOnOneLine(undo);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("the morning brief lists watched agents that haven't reported and can pause the watch", async ({ page, baseURL }, testInfo) => {
  const agentName = "Silence watch " + testInfo.project.name;
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, agentName);
  const created = await page.request.post("/api/actions", {
    headers, data: { agentName, verb: "Reviewed", summary: "Reviewed yesterday's notes.", category: "other", status: "completed", system: "Notes", occurredAt: "2026-12-10T10:10:00.000Z" },
  });
  expect(created.status()).toBe(201);
  await page.goto("/agents?workspaceId=" + workspaceId);
  await page.getByRole("link", { name: agentName, exact: true }).click();
  await page.getByLabel("Schedule").selectOption("daily");
  await page.getByLabel("Should report by").selectOption("2");
  await page.getByRole("button", { name: "Save schedule" }).click();
  await expect(page.getByRole("status")).toContainText("Schedule saved");

  await page.goto("/feed?workspaceId=" + workspaceId);
  const brief = page.getByRole("region", { name: "Morning brief" });
  await expect(brief.getByRole("heading", { name: "Hasn't reported" })).toBeVisible();
  await expect(brief.getByText(new RegExp(`${agentName} hasn't reported since`))).toBeVisible();
  await expect(brief.getByText(/didn't run/)).toHaveCount(0);
  await brief.getByRole("button", { name: "Pause watch" }).click();
  await expect(brief.getByRole("heading", { name: "Hasn't reported" })).toHaveCount(0);
});

test("personal workspaces can open and save morning email settings", async ({ page }) => {
  await page.goto("/settings/reports?workspaceId=dev-owner-personal");
  await expect(page.getByRole("heading", { name: "Morning email." })).toBeVisible();
  await expect(page.getByText("Preview only: no email")).toHaveCount(0);
  await page.getByRole("checkbox", { name: /Email the morning brief/ }).check();
  await page.getByRole("button", { name: "Save report settings" }).click();
  await expect(page.getByRole("status")).toContainText("Saved");
});

test("new workspaces start with the morning email on and can turn it off", async ({ page, baseURL }, testInfo) => {
  const setup = await page.request.post("/api/workspaces", {
    headers: { origin: baseURL! }, data: { name: "Default email " + testInfo.project.name },
  });
  expect(setup.status()).toBe(201);
  const { workspace } = await setup.json();
  await page.goto("/settings/reports?workspaceId=" + workspace.id);
  await expect(page.getByText("New workspaces start with this on.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Email the morning brief/ })).toBeChecked();
  await expect(page.getByLabel("Timezone")).toHaveValue("America/New_York");
  await expect(page.getByLabel("Daily at")).toHaveValue("9");
  await page.getByRole("checkbox", { name: /Email the morning brief/ }).uncheck();
  await page.getByRole("button", { name: "Save report settings" }).click();
  await expect(page.getByRole("status")).toContainText("Morning email is off");
  await page.reload();
  await expect(page.getByRole("checkbox", { name: /Email the morning brief/ })).not.toBeChecked();
});
