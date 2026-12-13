import { expect, test } from "@playwright/test";

const workspaceId = "dev-studio";
const roster = `/agents?workspaceId=${workspaceId}`;

test.use({ timezoneId: "America/Los_Angeles" });

test("manages each agent’s connections from the roster and keeps setup separate", async ({ page, isMobile }, testInfo) => {
  await page.goto(roster);
  const main = page.getByRole("main");
  const alex = main.getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Codex", exact: true }) })
    .filter({ has: page.getByText("Alex", { exact: true }) });
  const maya = main.getByRole("article").filter({ has: page.getByText("Maya", { exact: true }) });
  const grokBot = main.getByRole("article").filter({ has: page.getByRole("heading", { name: "Grok delegate fixture", exact: true }) });
  await expect(grokBot.getByText("Grok Bot sub-agent", { exact: true })).toBeVisible();
  await expect(grokBot.getByText("Reports through a shared connection.")).toBeVisible();
  await expect(grokBot.getByText(/^Connections \(/)).toHaveCount(0);
  const alexConnections = alex.getByText("Connections (2)", { exact: true });
  await alexConnections.focus();
  await alexConnections.press("Enter");
  await expect(alex.getByText("Read timeline only")).toBeVisible();
  await expect(alex.getByText("Add actions only")).toBeVisible();
  await expect(alex.getByText("Read and add actions")).toHaveCount(0);
  const lastUsed = alex.getByText(/Last used/).locator("time");
  await expect(lastUsed).toHaveAttribute("datetime", "2026-11-20T20:30:00.000Z");
  await expect(lastUsed).toHaveText(/12:30 PM PST$/);
  await expect(alex.locator('time[datetime="2026-07-20T20:30:00.000Z"]')).toHaveText(/1:30 PM PDT$/);
  await expect(alex.getByText("Never used", { exact: true })).toBeVisible();
  await maya.getByText("Connections (1)", { exact: true }).click();
  await expect(maya.getByText("Read and add actions")).toBeVisible();
  await main.getByText("Other connections (1)").click();
  await expect(main.getByText("Legacy browser connection")).toBeVisible();

  await main.getByRole("link", { name: "Add agent" }).click();
  await expect(page).toHaveURL(`/settings/keys?workspaceId=${workspaceId}`);
  await expect(main.getByRole("heading", { name: "Add an agent." })).toBeVisible();
  await expect(main.getByRole("button", { name: "Revoke" })).toHaveCount(0);
  await main.getByText("Advanced: API key").click();
  const name = `Browser agent ${testInfo.project.name}`;
  await main.getByRole("textbox", { name: "Agent name" }).fill(name);
  await main.getByRole("button", { name: "Create API key" }).click();
  await expect(main.getByText("Your new key")).toBeVisible();

  const myAgents = page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "My agents" });
  // A dev-server refresh can swallow the first client navigation after creating a key.
  await expect(async () => {
    if (!page.url().includes("/agents?")) await myAgents.click();
    await expect(page).toHaveURL(roster, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  const agent = main.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const details = agent.getByText("Connections (1)", { exact: true });
  await details.click();
  const revoke = agent.getByRole("button", { name: "Revoke" });
  if (isMobile) await revoke.tap();
  else await revoke.press("Enter");
  await expect(agent.getByText("Read and add actions · Revoked")).toBeVisible();
  await expect(agent.getByRole("button", { name: "Revoke" })).toHaveCount(0);
  if (!isMobile) await expect(details).toBeFocused();
  await page.reload();
  await details.click();
  await expect(agent.getByText("Read and add actions · Revoked")).toBeVisible();
});

test("members can see their own connections and cannot revoke a teammate’s connection", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "monologue-dev-user", value: "dev-maya", url: baseURL! }]);
  await page.goto(roster);
  const alex = page.getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Codex", exact: true }) })
    .filter({ has: page.getByText("Alex", { exact: true }) });
  const maya = page.getByRole("article").filter({ has: page.getByText("Maya", { exact: true }) });
  await expect(alex.getByRole("heading", { name: "Codex" })).toBeVisible();
  await expect(alex.getByText(/Connections/)).toHaveCount(0);
  await expect(alex.getByRole("button", { name: "Delete Codex", exact: true })).toHaveCount(0);
  await expect(maya.getByRole("button", { name: "Delete Codex", exact: true })).toBeVisible();
  await maya.getByText("Connections (1)", { exact: true }).click();
  await expect(maya.getByRole("button", { name: "Revoke" })).toBeVisible();
  await expect(page.getByText(/Other connections/)).toHaveCount(0);

  const attemptedRevocation = await page.request.delete("/api/keys", {
    headers: { origin: baseURL!, "x-monologue-workspace": workspaceId },
    data: { id: "browser-owner-connection" },
  });
  expect(attemptedRevocation.status()).toBe(404);
});

test("uses UTC when the browser cannot identify its local time zone", async ({ page }) => {
  const hydrationErrors: string[] = [];
  page.on("pageerror", error => { if (/hydrat/i.test(error.message)) hydrationErrors.push(error.message); });
  await page.addInitScript(() => {
    const resolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
    Intl.DateTimeFormat.prototype.resolvedOptions = function () {
      return { ...resolvedOptions.call(this), timeZone: "" };
    };
  });

  await page.goto(roster);
  const alex = page.getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Codex", exact: true }) })
    .filter({ has: page.getByText("Alex", { exact: true }) });
  await alex.getByRole("button", { name: "Edit name for Codex", exact: true }).click();
  await page.getByRole("textbox", { name: "Agent name" }).press("Escape");
  await alex.getByText("Connections (2)", { exact: true }).click();
  await expect(alex.getByText(/Last used/).locator("time")).toHaveText(/8:30 PM UTC$/);
  await expect(alex.locator('time[datetime="2026-07-20T20:30:00.000Z"]')).toHaveText(/8:30 PM UTC$/);
  expect(hydrationErrors).toEqual([]);
});
