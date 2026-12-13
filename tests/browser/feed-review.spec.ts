import { expect, test, type Page } from "@playwright/test";
import { reportingWorkspace } from "./reporting-workspace";

test.use({ timezoneId: "America/Los_Angeles" });

// Exercise the server-rendered controls before the application scripts arrive.
async function beforeHydration(page: Page, url: string, interact: () => Promise<void>) {
  let resume!: () => void;
  const scripts = new Promise<void>(resolve => { resume = resolve; });
  await page.route("**/_next/static/**/*.js*", async route => { await scripts; await route.continue(); });
  try {
    await page.goto(url, { waitUntil: "commit" });
    await interact();
  } finally {
    resume();
  }
}

test("an early keyboard selection survives the change from UTC to local dates", async ({ page, baseURL }, testInfo) => {
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, "Local dates " + testInfo.project.name);
  const report = await page.request.post("/api/actions", {
    headers, data: { agentName: "Night shift", verb: "Saved", summary: "Saved documentation",
      category: "file", system: "Files", status: "completed", occurredAt: "2026-02-02T03:00:00.000Z" },
  });
  expect(report.status()).toBe(201);
  const receipt = page.locator(".timeline-event");
  await beforeHydration(page, "/feed?workspaceId=" + workspaceId, async () => {
    await expect(page.locator(".calendar-day strong")).toHaveText("2");
    await receipt.focus();
    await expect(receipt).toBeFocused();
  });
  await expect(page.locator(".calendar-day strong")).toHaveText("1");
  await expect(receipt).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Saved documentation");
});

test.describe("server-rendered feed", () => {
  test.use({ javaScriptEnabled: false });
  test("refresh preserves filters and workspace before client scripts load", async ({ page, context, baseURL }) => {
    const select = (value: string) => context.addCookies([{ name: "monologue-workspace", value, url: baseURL! }]);
    await select("dev-studio");
    await page.goto("/feed?status=pending&project=Autumn+launch");
    await expect(page.locator(".timeline-event")).toHaveCount(1);
    await select("dev-owner-personal");
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(page).toHaveURL(/workspaceId=dev-studio/);
    const query = new URL(page.url()).searchParams;
    expect(query.get("status")).toBe("pending");
    expect(query.get("project")).toBe("Autumn launch");
    await expect(page.locator(".timeline-event")).toContainText("Submitted the customer refund");
  });
});

test("refresh and search stay in the visible workspace even if another tab switches", async ({ page, context, baseURL }) => {
  const select = (value: string) => context.addCookies([{ name: "monologue-workspace", value, url: baseURL! }]);
  await select("dev-studio");
  await page.goto("/feed");
  await expect(page.locator(".timeline-event")).toHaveCount(3);
  await select("dev-owner-personal");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page).toHaveURL(/workspaceId=dev-studio/);
  await page.getByRole("textbox", { name: "Search actions" }).fill("proposal");
  await page.keyboard.press("Enter");
  await expect(page.locator(".timeline-event")).toHaveCount(1);
  await expect(page.locator(".timeline-event")).toContainText("Sent the approved proposal");
  await page.locator(".timeline-event").click();
  expect(new URL(page.url()).searchParams.get("workspaceId")).toBe("dev-studio");
  await expect(page.getByRole("dialog")).toContainText("Alex");
});

test("handles unavailable choices and invalid ranges without losing filters", async ({ page }) => {
  await page.route("**/api/feed?*view=filters*", route => route.fulfill({ status: 503 }), { times: 1 });
  await beforeHydration(page, "/feed?workspaceId=dev-studio&project=Autumn+launch&system=Email", async () => {
    await page.locator(".filter-menu summary").click();
    await expect(page.getByText("Loading filter choices…")).toBeVisible();
  });
  await page.getByRole("button", { name: "Retry loading filter choices" }).click();
  const system = page.getByRole("combobox", { name: "System", exact: true });
  await expect(system.locator("option")).toHaveCount(4);
  await expect(system).toHaveValue("Email");
  await page.getByLabel("From", { exact: true }).fill("2026-11-02");
  await page.getByLabel("To", { exact: true }).fill("2026-11-01");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "end date" })).toBeVisible();
  await expect(page.locator(".timeline-event")).toHaveCount(1);
  await page.getByLabel("From", { exact: true }).fill("2026-11-01");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/from=/);
  const query = new URL(page.url()).searchParams;
  expect(query.get("from")).toBe("2026-11-01T07:00:00.000Z");
  expect(query.get("to")).toBe("2026-11-02T07:59:59.999Z");
  expect(query.get("project")).toBe("Autumn launch");
  expect(query.get("system")).toBe("Email");
});

test("long reports, filters and details fit narrow screens and keep secondary proof available", async ({ page, baseURL, isMobile }, testInfo) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 760 });
  const { workspaceId: id, headers } = await reportingWorkspace(page.request, baseURL!, "Report review " + testInfo.project.name);
  const project = "Long".repeat(90);
  const report = await page.request.post("/api/actions", {
    headers,
    data: {
      agentName: "Review", verb: "Sent", summary: "Sent " + "summary".repeat(100), category: "communication",
      status: "failed", system: "Mail", project, value: 29.99, currency: "usd", url: "https://example.test/message",
      metadata: { before: project, after: "Revised", receiptUrl: "https://example.test/proof", note: project },
    },
  });
  expect(report.status()).toBe(201);
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto("/feed?workspaceId=" + id + "&project=" + project);
  await page.getByRole("link", { name: "Needs attention" }).click();
  await expect(page).toHaveURL(/status=attention/);
  await expect(page.locator(".timeline-event .amount")).toHaveText("$29.99");
  await fits();
  await page.locator(".filter-menu summary").click();
  await expect(page.getByRole("combobox", { name: "Project", exact: true })).toHaveValue(project);
  await fits();
  await page.locator(".filter-menu summary").click();
  await page.locator(".timeline-event").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: "Open receipt" })).toHaveAttribute("href", "https://example.test/proof");
  await expect(dialog.getByRole("link", { name: "Open in Mail" })).toHaveAttribute("href", "https://example.test/message");
  expect(await dialog.locator("aside").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Remove project filter" })).toBeVisible();
});

test("clearing search keeps the displayed workspace, status and project, then resets in place", async ({ page }) => {
  await page.goto("/feed?workspaceId=dev-studio&search=missing&project=Autumn+launch&status=pending");
  await expect(page.getByText("No matching actions", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Clear search" }).click();
  await expect(page.locator(".timeline-event")).toHaveCount(1);
  const query = new URL(page.url()).searchParams;
  expect(Object.fromEntries(query)).toEqual({ workspaceId: "dev-studio", project: "Autumn launch", status: "pending" });
  await expect(page.locator(".timeline-event")).toContainText("Submitted the customer refund");
  await page.getByRole("link", { name: "Remove status filter" }).click();
  await expect(page.locator(".timeline-event")).toHaveCount(3);
  await page.getByRole("link", { name: "Clear all filters" }).click();
  await expect(page).toHaveURL(/\/feed\?workspaceId=dev-studio$/);
  await expect(page.getByText("Booked a table", { exact: false })).toHaveCount(0);
});

test("a profile filter can switch between teammates with the same agent name", async ({ page }, testInfo) => {
  await page.goto("/feed?workspaceId=dev-studio&agentId=dev-alex-agent");
  await expect(page.locator(".timeline-event")).toHaveCount(1);
  await page.locator(".filter-menu summary").click();
  const agent = page.getByRole("combobox", { name: "Agent", exact: true });
  await expect(agent.locator("option:checked")).toHaveText("Codex · Alex");
  await page.screenshot({ scale: "css", path: testInfo.outputPath("agent-filter.png"), fullPage: true, style: "nextjs-portal{display:none!important}" });
  await agent.selectOption({ label: "Codex · Maya" });
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.locator(".timeline-event")).toHaveCount(2);
  expect(new URL(page.url()).searchParams.get("agentId")).toBe("dev-maya-agent");
  await expect(page.locator(".timeline-event").first()).toContainText("Maya");
  await page.getByRole("link", { name: "Remove agent filter" }).click();
  await expect(page.locator(".timeline-event")).toHaveCount(3);
  const heading = (await page.getByRole("heading", { name: "What changed?" }).boundingBox())!;
  const header = (await page.locator(".product-header").boundingBox())!;
  expect(heading.y).toBeGreaterThanOrEqual(header.y + header.height);
  await page.screenshot({ scale: "css", path: testInfo.outputPath("shared-feed.png"), fullPage: true, style: "nextjs-portal{display:none!important}" });
});

test("filtering by calendar date covers the local day across daylight saving changes", async ({ page }) => {
  await page.goto("/feed?workspaceId=dev-studio");
  const toggle = page.locator(".filter-menu summary");
  await toggle.click();
  await page.getByLabel("From", { exact: true }).fill("2026-03-08");
  await page.getByLabel("To", { exact: true }).fill("2026-03-08");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/from=/);
  const query = new URL(page.url()).searchParams;
  expect(query.get("from")).toBe("2026-03-08T08:00:00.000Z");
  expect(query.get("to")).toBe("2026-03-09T06:59:59.999Z");
  await toggle.click();
  await expect(page.getByLabel("To", { exact: true })).toHaveValue("2026-03-08");
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(page.getByLabel("To", { exact: true })).toBeHidden();
});

test.describe("midnight clock changes", () => {
  test.use({ timezoneId: "America/Santiago" });
  test("the date picker includes both occurrences of the last hour", async ({ page }) => {
    await page.goto("/feed?workspaceId=dev-studio");
    await page.locator(".filter-menu summary").click();
    await page.getByLabel("From", { exact: true }).fill("2026-04-04");
    await page.getByLabel("To", { exact: true }).fill("2026-04-04");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/from=/);
    const query = new URL(page.url()).searchParams;
    expect(query.get("from")).toBe("2026-04-04T03:00:00.000Z");
    expect(query.get("to")).toBe("2026-04-05T03:59:59.999Z");
  });
});

test("a shared receipt keeps its person, project and keyboard focus on return", async ({ page }, testInfo) => {
  await page.goto("/feed?workspaceId=dev-studio&status=pending");
  const receipt = page.locator(".timeline-event");
  await receipt.focus();
  await page.keyboard.press("Enter");
  const detail = page.getByRole("dialog", { name: "Action details" });
  await expect(detail).toBeVisible();
  await expect(detail.getByRole("link", { name: "Close", exact: true })).toBeFocused();
  await expect(detail.getByText("Maya", { exact: true })).toBeVisible();
  await expect(detail.getByText("Autumn launch", { exact: true })).toBeVisible();
  await page.screenshot({ scale: "css", path: testInfo.outputPath("receipt.png"), animations: "disabled", style: "nextjs-portal{display:none!important}" });
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await expect(receipt).toBeFocused();
  await expect(page).toHaveURL(/workspaceId=dev-studio&status=pending$/);
});

test("legacy invalid currency cannot break the timeline or the receipt", async ({ page }) => {
  await page.goto("/feed?workspaceId=browser-legacy");
  const receipt = page.locator(".timeline-event");
  await expect(receipt).toContainText("Legacy currency receipt");
  await expect(receipt.locator(".amount")).toHaveText("1");
  await receipt.click();
  await expect(page.getByRole("dialog").getByText("1", { exact: true })).toBeVisible();
});

test("copying a receipt leaves private filters behind and handles a denied clipboard", async ({ page, baseURL }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    configurable: true, value: { writeText: async (text: string) => {
      if (sessionStorage.getItem("deny-copy")) throw new Error("Clipboard permission denied");
      sessionStorage.setItem("copied", text);
    } },
  }));
  await page.goto("/feed?workspaceId=dev-studio&search=proposal&status=completed&project=Autumn+launch");
  await page.locator(".timeline-event").click();
  const dialog = page.getByRole("dialog");
  const copy = dialog.getByRole("button", { name: "Copy receipt link" });
  await copy.click();
  await expect(dialog.getByText("Link copied", { exact: true })).toBeVisible();
  const link = await page.evaluate(() => sessionStorage.getItem("copied"));
  expect(link).toBe(`${baseURL}/feed?workspaceId=dev-studio&action=dev-action-alex`);
  await page.goto(link!);
  await expect(dialog).toContainText("Sent the approved proposal");
  await page.evaluate(() => sessionStorage.setItem("deny-copy", "1"));
  await copy.click();
  const fallback = dialog.getByRole("textbox", { name: "Select and copy the receipt link" });
  await expect(fallback).toHaveValue(link!);
  await expect(dialog.getByText("Link copied", { exact: true })).toHaveCount(0);
  await fallback.focus();
  expect(await fallback.evaluate((node: HTMLInputElement) => node.selectionEnd! - node.selectionStart!)).toBe(link!.length);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/feed\?workspaceId=dev-studio$/);
});

test("unavailable receipts leave the selected workspace and filters intact", async ({ page }) => {
  await page.goto("/feed?workspaceId=dev-owner-personal&status=completed&action=dev-action-alex");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Sent the approved proposal", { exact: false })).toHaveCount(0);
  await expect(page.getByText("This receipt is unavailable", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Dismiss" }).click();
  await expect(page).toHaveURL(/workspaceId=dev-owner-personal&status=completed$/);
});

test("recap opens only the failed and pending reports in its 24-hour window", async ({ page }) => {
  await page.goto("/recap?workspaceId=dev-studio");
  await expect(page.locator(".ledger-agents").getByText("Codex · Alex")).toBeVisible();
  await expect(page.locator(".ledger-agents").getByText("Codex · Maya")).toBeVisible();
  const legend = page.locator(".sketch-chart-legend");
  await expect(legend.getByText("Codex · Alex")).toBeVisible();
  await expect(legend.getByText("Codex · Maya")).toBeVisible();
  await page.getByRole("region", { name: "Daily report" }).getByRole("link", { name: /need.*attention/i }).click();
  await expect(page.locator(".timeline-event")).toHaveCount(1);
  await expect(page.locator(".timeline-event")).toContainText("pending");
  const query = new URL(page.url()).searchParams;
  expect(query.get("workspaceId")).toBe("dev-studio");
  expect(query.get("status")).toBe("attention");
  expect(Date.parse(query.get("to")!) - Date.parse(query.get("from")!)).toBe(86_400_000 - 1);
  await page.locator(".filter-menu summary").click();
  await page.getByRole("combobox", { name: "System", exact: true }).selectOption("Stripe");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page).toHaveURL(/system=Stripe/);
  const refined = new URL(page.url()).searchParams;
  for (const key of ["from", "to", "status", "workspaceId"]) expect(refined.get(key)).toBe(query.get(key));
});
