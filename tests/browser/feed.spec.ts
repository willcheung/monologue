import { expect, test } from "@playwright/test";

test("scrolls through a filtered timeline, retries a failed page and keeps loaded action details accessible", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/feed?**", async route => {
    if (!new URL(route.request().url()).searchParams.has("cursor")) return route.continue();
    requests++;
    if (requests === 1) await route.fulfill({ status: 503, body: "" });
    else await route.continue();
  });
  await page.goto("/feed?workspaceId=browser-activity&agentId=browser-agent-a");
  const cards = page.locator(".timeline-event");
  const more = page.getByRole("button", { name: "Load older actions" });
  await expect(cards).toHaveCount(25);
  expect(requests).toBe(0);
  await more.scrollIntoViewIfNeeded();
  await expect(page.getByText("Older actions couldn’t load. Try again.", { exact: true })).toBeVisible();
  await expect(cards).toHaveCount(25);
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(cards).toHaveCount(50);
  expect(requests).toBe(2);

  await cards.nth(40).click();
  const detail = page.getByRole("dialog", { name: "Action details" });
  await expect(detail).toBeVisible();
  await detail.getByRole("link", { name: "Close", exact: true }).click();
  await expect(cards).toHaveCount(50);
  await more.scrollIntoViewIfNeeded();
  await expect(cards).toHaveCount(75);
  await more.scrollIntoViewIfNeeded();
  // The button changes its accessible name while loading. Wait for the rows themselves.
  await expect(cards).toHaveCount(4 * 23);
  await expect(more).toHaveCount(0);
  const hrefs = await cards.evaluateAll(links => links.map(link => link.getAttribute("href")));
  // The fixture assigns the 23 odd-numbered actions per week to agent A.
  expect(hrefs).toHaveLength(4 * 23);
  expect(new Set(hrefs).size).toBe(hrefs.length);
  expect(requests).toBe(4);
});

test("checks workspace membership on each feed request", async ({ request }) => {
  const response = await request.get("/api/feed?workspaceId=browser-activity", { headers: { Cookie: "monologue-dev-user=missing-user" } });
  expect(response.status()).toBe(404);
  expect(await response.json()).not.toHaveProperty("actions");
});

test("loads workspace filter choices only when the menu opens", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).searchParams.get("view") === "filters") requests.push(request.url());
  });
  await page.goto("/feed?workspaceId=browser-activity");
  const filters = page.locator("details.filter-menu > summary");
  await expect(filters).toBeVisible();
  expect(requests).toHaveLength(0);
  await filters.click();
  await expect(page.getByRole("combobox", { name: "System", exact: true }).locator("option")).toHaveText(["All systems", "Fixture app"]);
  await expect(page.getByRole("combobox", { name: "Agent", exact: true }).locator("option")).toHaveText([
    "All agents", "Fixture agent #1", "Fixture agent #2",
  ]);
  await filters.click();
  await filters.click();
  expect(requests).toHaveLength(1);
});
