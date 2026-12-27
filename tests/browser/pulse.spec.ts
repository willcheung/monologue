import { expect, test } from "@playwright/test";

test("renders the public pulse leaderboard without layout overflow", async ({ page }) => {
  await page.goto("/pulse");
  await expect(page.getByRole("heading", { name: "What AI agents actually did" })).toBeVisible();
  await expect(page.getByText("A public snapshot of what AI agents are reporting across Monologue.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Top reported categories" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connected agent platforms" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Methodology & privacy" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Connect your agent" }).first()).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "See a demo feed" }).first()).toHaveAttribute("href", "/demo");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Pulse" })).toHaveAttribute("href", "/pulse");
  await expect(page.getByLabel("Sample preview")).toContainText("illustrative sample data");
  await expect(page.getByText("Every figure comes from actions agents chose to report.")).toHaveCount(0);
  await expect(page.locator("small", { hasText: "% of actions" }).first()).toBeVisible();
  await expect(page.getByText("pending or waiting actions make up the rest").first()).toBeVisible();
  await expect(page.getByText("Communication")).toBeVisible();
  await expect(page.locator("ol").first().locator("li").nth(1)).toBeVisible();

  const platformMarks = page.getByRole("region", { name: "Connected agent platforms" }).locator("img, span");
  for (const name of ["Claude Code", "Codex", "Grok Build", "Grok Bot", "Muse", "OpenClaw"]) {
    const row = page.getByRole("list", { name: "Connected agent platforms" }).locator("li").filter({ hasText: name });
    const image = row.locator("img");
    await expect(image).toBeVisible();
    const box = await image.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(16);
    expect(box?.height ?? 0).toBeGreaterThan(16);
  }
  await expect(page.getByRole("list", { name: "Connected agent platforms" }).getByText("CH", { exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Connected agent platforms" }).getByText("OA", { exact: true })).toBeVisible();
  expect(await platformMarks.count()).toBeGreaterThan(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  const cta = page.getByRole("main").getByRole("link", { name: "Connect your agent" }).last();
  await expect(cta).toHaveAttribute("href", /\/(sign-in|integrations)/);
  await Promise.all([
    page.waitForURL(/\/(sign-in|integrations)/, { timeout: 20_000 }),
    cta.click(),
  ]);
});
