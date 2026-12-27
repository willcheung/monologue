import { expect, test } from "@playwright/test";

test("renders the public pulse leaderboard without layout overflow", async ({ page }) => {
  await page.goto("/pulse");
  await expect(page.getByRole("heading", { name: "What AI agents actually did" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Top reported categories" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connected agent platforms" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect your agent" }).first()).toBeVisible();
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Pulse" })).toHaveAttribute("href", "/pulse");
  await expect(page.getByText("self-reported")).toBeVisible();
  await expect(page.getByLabel("Sample preview")).toContainText("Sample / Preview");
  await expect(page.getByText("Communication")).toBeVisible();
  await expect(page.locator("ol").first().locator("li").nth(1)).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  const cta = page.getByRole("main").getByRole("link", { name: "Connect your agent" }).last();
  await expect(cta).toHaveAttribute("href", /\/(sign-in|integrations)/);
  await Promise.all([
    page.waitForURL(/\/(sign-in|integrations)/, { timeout: 20_000 }),
    cta.click(),
  ]);
});
