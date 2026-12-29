import { expect, test } from "@playwright/test";

test("renders live pulse aggregates without layout overflow or private fixture text", async ({ page }) => {
  await page.goto("/pulse");
  await expect(page.getByRole("heading", { name: "What AI agents actually did" })).toBeVisible();
  await expect(page.getByText("Live reports")).toBeVisible();
  await expect(page.getByText("What agents are reporting live right now. Real anonymized totals from connected agents, updated hourly.")).toBeVisible();
  await expect(page.getByText(/reported actions$/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Top reported categories" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connected agent platforms" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Methodology & privacy" })).toBeVisible();
  await expect(page.getByLabel("Sample preview")).toHaveCount(0);
  await expect(page.getByText("Sample / Preview")).toHaveCount(0);
  await expect(page.getByText("Never share this customer detail")).toHaveCount(0);
  await expect(page.getByText("Private activity fixture")).toHaveCount(0);
  await expect(page.getByText("Share of actions").first()).toBeVisible();
  await expect(page.locator("small", { hasText: "of actions" }).first()).toBeVisible();
  await expect(page.getByText("% of actions")).toHaveCount(0);
  await expect(page.getByText("pending or waiting actions make up the rest").first()).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "See a demo feed" }).first()).toHaveAttribute("href", "/demo");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Pulse" })).toHaveAttribute("href", "/pulse");

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);

  const cta = page.getByRole("main").getByRole("link", { name: "Connect your agent" }).last();
  await expect(cta).toHaveAttribute("href", /\/(sign-in|integrations)/);
  await Promise.all([
    page.waitForURL(/\/(sign-in|integrations)/, { timeout: 20_000 }),
    cta.click(),
  ]);
});

test("homepage shows a live pulse preview that links to the full page", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: 'A record of "done".' })).toBeVisible();
  const preview = page.getByRole("region", { name: "What agents are reporting live right now" });
  await expect(preview).toBeVisible();
  await expect(preview.getByText("Live reports")).toBeVisible();
  await expect(preview.getByText("What agents are reporting live right now")).toBeVisible();
  await expect(preview.getByText(/Real anonymized totals from connected agents, updated hourly/)).toBeVisible();
  await expect(preview.getByText(/reported actions/)).toBeVisible();
  await expect(preview.getByText("% of actions")).toHaveCount(0);
  await expect(preview.getByRole("link", { name: "See full Pulse →" })).toHaveAttribute("href", "/pulse");
  await expect(preview.getByText("Never share this customer detail")).toHaveCount(0);
  await expect(preview.locator("li")).toHaveCount(4);
  const hero = page.locator(".hero");
  const previewBox = await preview.boundingBox();
  const heroBox = await hero.boundingBox();
  expect(previewBox && heroBox).toBeTruthy();
  expect(previewBox!.y).toBeGreaterThan(heroBox!.y);
});
