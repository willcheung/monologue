import { expect, test } from "@playwright/test";

const arrivalKey = "browser-arrival-fixture-key";

test("distinguishes no connection, a connected agent, and a feed that already has actions", async ({ page }, testInfo) => {
  await page.goto("/feed?workspaceId=browser-empty");
  await expect(page.getByRole("heading", { name: "Connect an agent" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy setup instructions" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Waiting for the first report" })).toHaveCount(0);
  await expect(page.getByText("Pending MCP")).toHaveCount(0);
  await expect(page.getByText("Revoked key")).toHaveCount(0);
  await expect(page.getByText("Reader", { exact: true })).toHaveCount(0);

  await page.goto("/feed?workspaceId=browser-waiting");
  await expect(page.getByRole("heading", { name: "Waiting for the first report" })).toBeVisible();
  await expect(page.getByText("Scout is connected. Nothing has been reported yet.")).toBeVisible();
  await expect(page.getByText("Fixture scout")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy prompt" })).toBeVisible();
  await expect(page.getByLabel("Prompt for your agent")).toContainText("report_action");
  await expect(page.getByRole("link", { name: "Connect over MCP" })).toHaveAttribute("href", "/developers");
  const apiKeyFallback = page.getByText("Using an API key instead?");
  await expect(apiKeyFallback).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy test call" })).toBeHidden();
  await apiKeyFallback.click();
  await expect(page.getByRole("button", { name: "Copy test call" })).toBeVisible();
  await expect(page.getByLabel("Test call")).toContainText("/api/actions");
  await expect(page.getByLabel("Test call")).toContainText("$MONOLOGUE_API_KEY");
  await expect(page.getByText("browser-waiting-fixture-key")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy setup instructions" })).toHaveCount(0);
  await apiKeyFallback.click();
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.setViewportSize(testInfo.project.name === "desktop" ? { width: 1280, height: 1500 } : { width: 390, height: 1700 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.project.name === "desktop" ? "/opt/cursor/artifacts/feed-waiting-after.png" : "/opt/cursor/artifacts/feed-waiting-mobile.png" });

  await page.goto("/feed?workspaceId=browser-waiting-mcp");
  await expect(page.getByText("Claude Code is connected. Nothing has been reported yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy prompt" })).toBeVisible();
  const prompt = page.getByLabel("Prompt for your agent");
  await expect(prompt).toContainText("report_action");
  await expect(prompt).toContainText("Do not send agentName, agentId, or source.");
  await expect(prompt).not.toContainText("agentName\":");
  await expect(page.getByText("Using an API key instead?")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Connect over MCP" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copy test call" })).toHaveCount(0);
  if (testInfo.project.name === "desktop") {
    await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
    await page.screenshot({ path: "/opt/cursor/artifacts/feed-waiting-mcp.png", fullPage: true });
  }

  await page.goto("/feed?workspaceId=dev-studio");
  await expect(page.locator(".timeline-event").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connect an agent" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Waiting for the first report" })).toHaveCount(0);

  await page.goto("/feed?workspaceId=browser-waiting&search=nothing-matches");
  await expect(page.getByRole("heading", { name: "No matching actions" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Waiting for the first report" })).toHaveCount(0);
});

test("switches to the normal feed when the first report arrives", async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "One posted report is enough to prove the handoff.");
  await page.goto("/feed?workspaceId=browser-arrival");
  await expect(page.getByRole("heading", { name: "Waiting for the first report" })).toBeVisible();
  const response = await request.post("/api/actions", {
    headers: { Authorization: `Bearer ${arrivalKey}` },
    data: {
      agentName: "Scout", verb: "pushed", summary: "Pushed the browser fixture's first report.",
      category: "code", status: "completed", system: "GitHub", externalId: "browser-waiting-first",
    },
  });
  expect(response.status()).toBe(201);
  await expect(page.getByRole("link", { name: /Pushed the browser fixture's first report/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Waiting for the first report" })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "1 action" })).toBeVisible();
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.screenshot({ path: "/opt/cursor/artifacts/feed-first-report.png", fullPage: true });
});
