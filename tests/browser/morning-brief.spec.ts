import { expect, test } from "@playwright/test";
import { reportingWorkspace } from "./reporting-workspace";

test("empty feeds keep the setup state and skip the morning brief", async ({ page }) => {
  await page.goto("/feed?workspaceId=browser-empty");
  await expect(page.getByRole("heading", { name: "Connect an agent" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Morning brief" })).toHaveCount(0);
});

test("the morning brief clears rows and sections, restores failed clears, and keeps receipts after reload", async ({ page, baseURL }, testInfo) => {
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, "Morning brief " + testInfo.project.name);
  const reports = [
    { verb: "Asked", summary: "Need approval to refund the customer.", category: "finance", status: "pending", attention: "needs_you", system: "Stripe", externalId: "brief-needs", url: "https://example.test/refund" },
    { verb: "Sent", summary: "Failed to send the launch note.", category: "communication", status: "failed", system: "Email", externalId: "brief-failed" },
    { verb: "Queued", summary: "Failed to queue the announcement.", category: "communication", status: "failed", system: "Email", externalId: "brief-retry" },
    { verb: "Submitted", summary: "Submitted the listing for marketplace review.", category: "other", status: "pending", system: "Marketplace", externalId: "brief-wait" },
    { verb: "Pushed", summary: "Pushed the overnight fix.", category: "code", status: "completed", system: "GitHub", externalId: "brief-done", value: 18.25, currency: "USD" },
  ];
  const ids = new Map<string, string>();
  for (const report of reports) {
    const response = await page.request.post("/api/actions", { headers, data: { agentName: "Brief agent", ...report } });
    expect(response.status()).toBe(201);
    ids.set(report.externalId, (await response.json()).id);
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
  await needs.getByRole("link", { name: "View: Need approval to refund the customer.", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Action details" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Action details" })).toHaveCount(0);

  const clearNeedsPath = `/api/actions/${ids.get("brief-needs")}/triage`;
  let releaseClear!: () => void;
  const allowClear = new Promise<void>(resolve => { releaseClear = resolve; });
  await page.route(clearNeedsPath, async route => {
    await allowClear;
    await route.continue();
  });
  const cleared = page.waitForResponse(response => new URL(response.url()).pathname === clearNeedsPath);
  try {
    await needs.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(needs).toHaveCount(0);
    await expect(brief.getByRole("heading", { name: "Morning brief" })).toBeFocused();
  } finally {
    releaseClear();
  }
  expect((await cleared).ok()).toBe(true);

  const failed = brief.getByRole("region", { name: "Failed", exact: true });
  const retryPath = `/api/actions/${ids.get("brief-retry")}/triage`;
  const retryRow = failed.locator(".morning-brief-item").filter({ hasText: "Failed to queue the announcement." });
  const otherRow = failed.locator(".morning-brief-item").filter({ hasText: "Failed to send the launch note." });
  await page.route(retryPath, route => route.fulfill({ status: 500 }));
  await retryRow.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(otherRow.getByRole("button", { name: "Clear", exact: true })).toBeFocused();
  await expect(failed.getByRole("alert")).toHaveText("Could not clear 1 item. Try again.");
  await failed.getByRole("button", { name: "Clear all" }).click();
  await expect(failed.getByRole("alert")).toHaveText("Could not clear 1 item. Try again.");
  await expect(failed.getByText("Failed to queue the announcement.")).toBeVisible();
  await expect(failed.getByText("Failed to send the launch note.")).toHaveCount(0);
  await page.unroute(retryPath);

  await page.reload();
  await expect(needs).toHaveCount(0);
  await expect(failed.getByText("Failed to queue the announcement.")).toBeVisible();
  await expect(failed.getByText("Failed to send the launch note.")).toHaveCount(0);
  await expect(page.locator(".timeline-event").filter({ hasText: "Need approval to refund the customer." })).toBeVisible();
  await expect(page.locator(".timeline-event").filter({ hasText: "Failed to send the launch note." })).toBeVisible();
  await page.getByRole("link", { name: "Open items" }).click();
  await expect(page.locator(".timeline-event").filter({ hasText: "Need approval to refund the customer." })).toHaveCount(0);
});

test("Clear all sends every triage request before any response and survives a reload during the batch", async ({ page, baseURL }, testInfo) => {
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, "Concurrent brief clears " + testInfo.project.name);
  const paths = new Set<string>();
  for (const summary of ["Could not send the invoice.", "Could not send the receipt."]) {
    const created = await page.request.post("/api/actions", {
      headers, data: { agentName: "Brief agent", verb: "Sent", summary, category: "communication", status: "failed", system: "Email" },
    });
    expect(created.status()).toBe(201);
    paths.add(`/api/actions/${(await created.json()).id}/triage`);
  }

  const saved = new Set<string>();
  let releaseResponses!: () => void;
  const allowResponses = new Promise<void>(resolve => { releaseResponses = resolve; });
  await page.route(url => paths.has(url.pathname), async route => {
    const response = await route.fetch();
    if (response.ok()) saved.add(new URL(route.request().url()).pathname);
    await allowResponses;
    await route.fulfill({ response });
  });

  await page.goto("/feed?workspaceId=" + workspaceId);
  const brief = page.getByRole("region", { name: "Morning brief" });
  const failed = brief.getByRole("region", { name: "Failed", exact: true });
  try {
    await failed.getByRole("button", { name: "Clear all" }).click();
    await expect(brief.getByRole("heading", { name: "Morning brief" })).toBeFocused();
    // Both writes must reach the server before the client receives either response.
    await expect.poll(() => saved.size).toBe(paths.size);
    await page.reload();
    await expect(failed).toHaveCount(0);
    await expect(page.locator(".timeline-event").filter({ hasText: "Could not send" })).toHaveCount(2);
  } finally {
    releaseResponses();
  }
});

test("a cleared row can reappear after undo and an in-place refresh", async ({ page, baseURL }, testInfo) => {
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, "Reopened brief row " + testInfo.project.name);
  const summary = "Could not send the reminder.";
  const created = await page.request.post("/api/actions", {
    headers, data: { agentName: "Brief agent", verb: "Sent", summary, category: "communication", status: "failed", system: "Email" },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();

  await page.goto("/feed?workspaceId=" + workspaceId);
  const brief = page.getByRole("region", { name: "Morning brief" });
  const row = brief.locator(".morning-brief-item").filter({ hasText: summary });
  await row.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.locator(".timeline-event").getByText("dismissed", { exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);

  const reopened = await page.request.post(`/api/actions/${id}/triage`, {
    headers: { origin: baseURL!, "x-monologue-workspace": workspaceId }, data: { state: null },
  });
  expect(reopened.ok()).toBe(true);
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(row).toBeVisible();
});

test.describe("localized brief", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  test("keeps localized amounts visible while fetching a new window", async ({ page, baseURL }, testInfo) => {
    const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, "Localized brief " + testInfo.project.name);
    const summary = "Could not send the localized report.";
    const created = await page.request.post("/api/actions", {
      headers, data: { agentName: "Brief agent", verb: "Sent", summary, category: "communication", status: "failed", system: "Email" },
    });
    expect(created.status()).toBe(201);

    let delayRefresh = false;
    let refreshRequests = 0;
    let releaseRefresh!: () => void;
    const allowRefresh = new Promise<void>(resolve => { releaseRefresh = resolve; });
    await page.route(url => url.pathname === "/api/feed" && url.searchParams.get("timeZone") === "America/Los_Angeles", async route => {
      const refreshing = delayRefresh;
      if (refreshing) refreshRequests++;
      const response = await route.fetch();
      const brief = await response.json();
      if (refreshing) await allowRefresh;
      const total = refreshing ? 24 : 12;
      await route.fulfill({ response, json: { ...brief, reportedAmounts: [{ currency: "USD", total, label: `$${total}.00` }] } });
    });

    await page.goto("/feed?workspaceId=" + workspaceId);
    const brief = page.getByRole("region", { name: "Morning brief" });
    // The modal suppresses background accessibility roles while open.
    const amount = page.locator(".morning-brief-amounts");
    try {
      await expect(amount).toHaveText("Reported amounts: $12.00");
      delayRefresh = true;
      await brief.getByRole("link", { name: `View: ${summary}`, exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Action details" })).toBeVisible();
      await expect.poll(() => refreshRequests).toBeGreaterThan(0);
      await expect(amount).toHaveText("Reported amounts: $12.00");
    } finally {
      releaseRefresh();
    }
    await expect(amount).toHaveText("Reported amounts: $24.00");
  });
});

test("morning brief rows keep long summaries compact alongside View and Clear", async ({ page, baseURL }, testInfo) => {
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, "Brief row layout " + testInfo.project.name);
  const summary = "Failed to send the launch note to every customer on the waitlist after the payment provider timed out twice. The scheduled follow-up also needs review.";
  const created = await page.request.post("/api/actions", {
    headers, data: { agentName: "Brief agent", verb: "Sent", summary, category: "communication", status: "failed", system: "Email", externalId: "brief-row-layout" },
  });
  expect(created.status()).toBe(201);

  await page.goto("/feed?workspaceId=" + workspaceId);
  const brief = page.getByRole("region", { name: "Morning brief" });
  const failed = brief.locator(".morning-brief-item").filter({ hasText: summary });
  const copy = failed.getByText(summary, { exact: true });
  const view = failed.getByRole("link", { name: `View: ${summary}`, exact: true });
  const clear = failed.getByRole("button", { name: "Clear", exact: true });

  for (const width of testInfo.project.name === "mobile" ? [390, 320] : [1280, 800, 761]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(copy).toBeVisible();
    await expect(view).toBeVisible();
    await expect(clear).toBeVisible();
    const layout = await copy.evaluate(element => {
      const style = getComputedStyle(element);
      return {
        clamp: style.webkitLineClamp, height: element.clientHeight, fullHeight: element.scrollHeight,
        lineHeight: parseFloat(style.lineHeight), right: element.getBoundingClientRect().right,
      };
    });
    expect(layout.clamp).toBe("2");
    expect(layout.height).toBeLessThanOrEqual(Math.ceil(layout.lineHeight * 2));
    if (width <= 390) expect(layout.fullHeight).toBeGreaterThan(layout.height);
    expect((await view.boundingBox())!.x).toBeGreaterThan(layout.right);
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
