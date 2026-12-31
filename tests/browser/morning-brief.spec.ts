import { expect, test } from "@playwright/test";
import { reportingWorkspace } from "./reporting-workspace";

test("empty feeds keep the setup state and skip the morning brief", async ({ page }) => {
  await page.goto("/feed?workspaceId=browser-empty");
  await expect(page.getByRole("heading", { name: "Connect an agent" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Morning brief" })).toHaveCount(0);
});

test("Done counts open the matching completed timeline and sync the agent filter", async ({ page, baseURL }, testInfo) => {
  const name = `Done drill-down ${testInfo.project.name}`;
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, name);
  const reports = [
    { summary: "CEO completed the weekly update", metadata: { grokBotName: "Monologue CEO" } },
    { summary: "Billion completed the launch update", metadata: { grokBotName: "Billion" } },
    { summary: "Published the distribution update", metadata: { grokBotName: "@willcheung X Distribution" } },
    { summary: "The connected agent completed its own update" },
    { summary: "CEO waiting for a reply", status: "pending", metadata: { grokBotName: "Monologue CEO" } },
  ];
  for (const report of reports) {
    const response = await page.request.post("/api/actions", {
      headers, data: { agentName: name, verb: "Updated", category: "communication", status: "completed", system: "Email", ...report },
    });
    expect(response.status()).toBe(201);
  }
  const regular = await page.request.post("/api/keys", {
    headers: { origin: baseURL!, "x-monologue-workspace": workspaceId }, data: { name: "Regular Scout" },
  });
  expect(regular.status()).toBe(201);
  const { key } = await regular.json();
  const reported = await page.request.post("/api/actions", {
    headers: { Authorization: `Bearer ${key.key}` },
    data: { agentName: "Regular Scout", verb: "Sent", summary: "Scout sent the completed report", category: "communication", status: "completed", system: "Email" },
  });
  expect(reported.status()).toBe(201);

  await page.goto(`/feed?workspaceId=${workspaceId}`);
  const ceo = page.getByRole("link", { name: "Filter timeline to Monologue CEO: 1 completed" });
  await ceo.getByText("1 completed").click();
  await expect(page).toHaveURL(/grokBotName=Monologue\+CEO.*#timeline$/);
  const timeline = page.getByRole("region", { name: "Timeline" });
  await expect(timeline).toBeFocused();
  await expect(timeline.locator(".timeline-event")).toHaveText([/CEO completed the weekly update/]);
  await expect(timeline.locator(".timeline-event")).toContainText("Monologue CEO");
  await expect(timeline.getByRole("link", { name: "Remove agent filter" })).toHaveText("Monologue CEO");
  await expect(timeline.getByRole("link", { name: "Clear all filters" })).toBeInViewport();
  await page.locator(".filter-menu summary").click();
  await expect(page.getByRole("combobox", { name: "Agent", exact: true }).locator("option:checked")).toHaveText("Monologue CEO");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(timeline.locator(".timeline-event")).toHaveText([/CEO completed the weekly update/]);
  await expect(page).toHaveURL(/grokBotName=Monologue\+CEO.*#timeline$/);
  await ceo.press("Enter");
  await expect(timeline).toBeFocused();

  await page.getByRole("link", { name: "Filter timeline to @willcheung X Distribution: 1 completed" }).press("Enter");
  await expect(page).toHaveURL(/grokBotName=%40willcheung\+X\+Distribution.*#timeline$/);
  expect(new URL(page.url()).searchParams.get("grokBotName")).toBe("@willcheung X Distribution");
  await expect(timeline.locator(".timeline-event")).toHaveText([/Published the distribution update/]);
  await timeline.getByRole("link", { name: "Remove agent filter" }).press("Enter");
  await expect(timeline).toBeFocused();
  await expect(timeline.locator(".timeline-event")).toHaveCount(5);

  await page.getByRole("link", { name: "Filter timeline to Regular Scout: 1 completed" }).press("Enter");
  await expect(timeline.locator(".timeline-event")).toHaveText([/Scout sent the completed report/]);
  expect(new URL(page.url()).searchParams.has("grokBotName")).toBe(false);

  await page.getByRole("link", { name: `Filter timeline to ${name}: 1 completed` }).press("Enter");
  await expect(timeline.locator(".timeline-event")).toHaveText([/The connected agent completed its own update/]);
  await timeline.getByRole("link", { name: "Clear all filters" }).press("Enter");
  await expect(timeline).toBeFocused();
  await expect(timeline.locator(".timeline-event")).toHaveCount(6);
  await expect(timeline.getByRole("link", { name: "Remove agent filter" })).toHaveCount(0);
});

test("the demo Done rows filter the sample timeline and clear in one click", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("link", { name: "Filter timeline to Casey · Coding agent: 2 completed" }).getByText("2 completed").click();
  const timeline = page.getByRole("region", { name: "Timeline" });
  await expect(timeline).toBeFocused();
  await expect(timeline.locator(".timeline-event")).toHaveCount(2);
  await expect(timeline.getByRole("status")).toHaveText("Casey · Coding agent · 2 completed");
  await timeline.getByRole("link", { name: "Clear filter" }).click();
  await expect(timeline.locator(".timeline-event")).toHaveCount(12);
  await expect(timeline).toBeFocused();
});

test("the morning brief clears rows and sections, restores failed clears, and keeps receipts after reload", async ({ page, baseURL }, testInfo) => {
  const agentName = "Morning brief " + testInfo.project.name;
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, agentName);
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
  await needs.getByRole("link", { name: `View: Need approval to refund the customer. (${agentName} · Alex)`, exact: true }).click();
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

for (const button of ["Clear", "Clear all"]) {
  test(`${button} keeps rows hidden across a reload before the writes commit`, async ({ page, baseURL }, testInfo) => {
    const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, `${button} before reload ${testInfo.project.name}`);
    const summaries = button === "Clear" ? ["Could not send the invoice."] : ["Could not send the invoice.", "Could not send the receipt."];
    const requests = new Map<string, number>();
    for (const summary of summaries) {
      const created = await page.request.post("/api/actions", {
        headers, data: { agentName: "Brief agent", verb: "Sent", summary, category: "communication", status: "failed", system: "Email" },
      });
      expect(created.status()).toBe(201);
      requests.set(`/api/actions/${(await created.json()).id}/triage`, 0);
    }

    let releaseWrites!: () => void;
    const allowWrites = new Promise<void>(resolve => { releaseWrites = resolve; });
    await page.route(url => requests.has(url.pathname), async route => {
      const path = new URL(route.request().url()).pathname;
      requests.set(path, requests.get(path)! + 1);
      await allowWrites;
      await route.continue();
    });

    await page.goto("/feed?workspaceId=" + workspaceId);
    const brief = page.getByRole("region", { name: "Morning brief" });
    const failed = brief.getByRole("region", { name: "Failed", exact: true });
    const timeline = page.locator(".timeline-event").filter({ hasText: "Could not send" });
    const dismissed = timeline.getByText("dismissed", { exact: true });
    try {
      await failed.getByRole("button", { name: button, exact: true }).click();
      // All writes must be sent before any are allowed to reach the database.
      await expect.poll(() => [...requests.values()]).toEqual(summaries.map(() => 1));
      await expect(failed).toHaveCount(0);
      await page.reload();
      await expect.poll(() => [...requests.values()]).toEqual(summaries.map(() => 2));
      await expect(timeline).toHaveCount(summaries.length);
      await expect(dismissed).toHaveCount(0);
      await expect(failed).toHaveCount(0);
    } finally {
      releaseWrites();
    }
    await expect(dismissed).toHaveCount(summaries.length);
    await page.reload();
    await expect(failed).toHaveCount(0);
    await expect(dismissed).toHaveCount(summaries.length);
  });
}

test("a row reopened during Clear all reappears in the next seed after confirmation", async ({ page, baseURL }, testInfo) => {
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, "Reopened brief row " + testInfo.project.name);
  const summary = "Could not send the reminder.";
  async function report(summary: string, status: "failed" | "completed" = "failed") {
    const created = await page.request.post("/api/actions", {
      headers, data: { agentName: "Brief agent", verb: "Sent", summary, category: "communication", status, system: "Email" },
    });
    expect(created.status()).toBe(201);
    return (await created.json()).id as string;
  }
  const reopenPath = `/api/actions/${await report(summary)}/triage`;
  const otherPath = `/api/actions/${await report("Could not send the update.")}/triage`;

  let firstSaved = false;
  let otherSent = false;
  let releaseBatch!: () => void;
  const allowBatch = new Promise<void>(resolve => { releaseBatch = resolve; });
  await page.route(reopenPath, async route => {
    const response = await route.fetch();
    firstSaved = response.ok();
    await allowBatch;
    await route.fulfill({ response });
  });
  await page.route(otherPath, async route => {
    otherSent = true;
    await allowBatch;
    await route.continue();
  });

  await page.goto("/feed?workspaceId=" + workspaceId);
  const brief = page.getByRole("region", { name: "Morning brief" });
  const failed = brief.getByRole("region", { name: "Failed", exact: true });
  const row = brief.getByText(summary, { exact: true });
  try {
    await failed.getByRole("button", { name: "Clear all" }).click();
    await expect.poll(() => firstSaved && otherSent).toBe(true);

    const reopened = await page.request.post(reopenPath, {
      headers: { origin: baseURL!, "x-monologue-workspace": workspaceId }, data: { state: null },
    });
    expect(reopened.ok()).toBe(true);
    const freshReport = "Sent a new confirmation.";
    await report(freshReport, "completed");
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(page.locator(".timeline-event").filter({ hasText: freshReport })).toBeVisible();
    await expect(row).toHaveCount(0);
  } finally {
    releaseBatch();
  }

  await expect(row).toBeVisible();
  await expect(failed.getByText("Could not send the update.")).toHaveCount(0);
});

test.describe("localized brief", () => {
  test.use({ timezoneId: "America/Los_Angeles" });

  test("keeps localized amounts visible while fetching a new window", async ({ page, baseURL }, testInfo) => {
    const agentName = "Localized brief " + testInfo.project.name;
    const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, agentName);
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
      await brief.getByRole("link", { name: `View: ${summary} (${agentName} · Alex)`, exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Action details" })).toBeVisible();
      await expect.poll(() => refreshRequests).toBeGreaterThan(0);
      await expect(amount).toHaveText("Reported amounts: $12.00");
    } finally {
      releaseRefresh();
    }
    await expect(amount).toHaveText("Reported amounts: $24.00");
  });

  test("pausing a watch updates the morning brief even when the localized refresh fails", async ({ page, baseURL }, testInfo) => {
    const agentName = "Silence watch " + testInfo.project.name;
    const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, agentName);
    const created = await page.request.post("/api/actions", {
      headers, data: { agentName, verb: "Reviewed", summary: "Reviewed yesterday's notes.", category: "other", status: "completed", system: "Notes", occurredAt: new Date(Date.now() - 7 * 86_400_000).toISOString() },
    });
    expect(created.status()).toBe(201);
    await page.goto("/agents?workspaceId=" + workspaceId);
    await page.getByRole("link", { name: agentName, exact: true }).click();
    await page.getByLabel("Schedule").selectOption("daily");
    await page.getByLabel("Should report by").selectOption("2");
    await page.getByRole("button", { name: "Save schedule" }).click();
    await expect(page.getByRole("status")).toContainText("Schedule saved");

    let pauseRequested = false;
    const localizedBrief = (url: URL) => url.pathname === "/api/feed" && url.searchParams.get("view") === "brief";
    await page.route(localizedBrief, async route => {
      if (pauseRequested) {
        await route.fulfill({ status: 500 });
        return;
      }
      const response = await route.fetch();
      const brief = await response.json();
      await route.fulfill({ response, json: { ...brief, reportedAmounts: [{ currency: "USD", total: 12, label: "$12.00" }] } });
    });

    await page.goto("/feed?workspaceId=" + workspaceId);
    const brief = page.getByRole("region", { name: "Morning brief" });
    await expect(brief.getByRole("heading", { name: "Hasn't reported" })).toBeVisible();
    await expect(brief.getByText(new RegExp(`${agentName} hasn't reported since`))).toBeVisible();
    await expect(brief.getByText(/didn't run/)).toHaveCount(0);
    await expect(brief.getByText("Reported amounts: $12.00")).toBeVisible();
    pauseRequested = true;
    const refresh = page.waitForResponse(response => localizedBrief(new URL(response.url())) && response.status() === 500);
    await brief.getByRole("button", { name: "Pause watch" }).click();
    await refresh;
    await expect(brief.getByRole("heading", { name: "Hasn't reported" })).toHaveCount(0);
  });
});

test("morning brief rows keep long summaries compact alongside View and Clear", async ({ page, baseURL }, testInfo) => {
  const agentName = "Brief row layout " + testInfo.project.name;
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, agentName);
  const summary = "Failed to send the launch note to every customer on the waitlist after the payment provider timed out twice. The scheduled follow-up also needs review.";
  const created = await page.request.post("/api/actions", {
    headers, data: { agentName: "Brief agent", verb: "Sent", summary, category: "communication", status: "failed", system: "Email", externalId: "brief-row-layout" },
  });
  expect(created.status()).toBe(201);

  await page.goto("/feed?workspaceId=" + workspaceId);
  const brief = page.getByRole("region", { name: "Morning brief" });
  const failed = brief.locator(".morning-brief-item").filter({ hasText: summary });
  const copy = failed.getByText(summary, { exact: true });
  const view = failed.getByRole("link", { name: `View: ${summary} (${agentName} · Alex)`, exact: true });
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
