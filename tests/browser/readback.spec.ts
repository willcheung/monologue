import { expect, test } from "@playwright/test";

test("shows a fixture read-back below the sample feed and keeps sign-up first", async ({ page }) => {
  const apiCalls: string[] = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) apiCalls.push(pathname);
  });
  await page.goto("/demo");
  const banner = page.getByRole("complementary", { name: "Sample data" });
  const signup = banner.getByRole("link", { name: "Sign up" });
  const feed = page.getByRole("region", { name: "Agent actions" });
  const readback = page.getByRole("region", { name: "Ask any connected agent what happened." });
  await expect(signup).toBeVisible();
  await expect(readback.getByText("What did my agents do on March 18?")).toBeVisible();
  await expect(readback).toContainText("Moved the vendor call off the standup");
  await expect(readback).toContainText("Answered from the reports above.");
  await expect(readback).not.toContainText("health check");
  await expect(readback).not.toContainText("maxRetries");
  await expect(readback.locator("a, button")).toHaveCount(0);

  const brief = page.getByRole("region", { name: "Morning brief" });
  await expect(brief).toBeVisible();
  await expect(brief.getByText("Nightly backup bot hasn't reported")).toBeVisible();
  await expect(brief.getByText(/didn't run/)).toHaveCount(0);
  const failed = brief.locator(".morning-brief-item").filter({ hasText: "Sent the signed contract to legal." });
  await failed.getByRole("button", { name: "Resolve" }).click();
  await expect(failed.getByText("resolved")).toBeVisible();
  await failed.getByRole("button", { name: "Undo" }).click();
  await expect(failed.getByRole("button", { name: "Resolve" })).toBeVisible();
  await brief.getByRole("button", { name: "Pause watch" }).click();
  await expect(brief.getByRole("heading", { name: "Hasn't reported" })).toHaveCount(0);

  const bannerBox = await banner.boundingBox();
  const briefBox = await brief.boundingBox();
  const feedBox = await feed.boundingBox();
  const readbackBox = await readback.boundingBox();
  expect(bannerBox && briefBox && feedBox && readbackBox).toBeTruthy();
  expect(bannerBox!.y).toBeLessThan(briefBox!.y);
  expect(briefBox!.y).toBeLessThan(feedBox!.y);
  expect(readbackBox!.y).toBeGreaterThan(feedBox!.y);
  expect(apiCalls).toEqual([]);
});

test("homepage headline is server-rendered as what agents did", async ({ page }) => {
  const response = await page.request.get("/");
  expect(response.ok()).toBeTruthy();
  const html = await response.text();
  expect(html).toMatch(/agents <em class="rotating-action"[^>]*>did\.<\/em>/);
  expect(html).not.toMatch(/agents <em class="rotating-action"[^>]*>sent\.<\/em>/);
});

test("homepage sample sits under Get started and links to the fixture", async ({ page }) => {
  await page.goto("/");
  const steps = page.locator("#how-it-works");
  const primary = steps.getByRole("link", { name: "Get started" });
  const readback = steps.getByRole("region", { name: "Ask any connected agent what happened." });
  await expect(page.locator(".hero .hero-primary").first()).toBeVisible();
  await expect(primary).toBeVisible();
  await expect(readback.getByText("What did my agents do on March 18?")).toBeVisible();
  await expect(readback).toContainText("Sam, Ivy, and Casey reported 12 actions");
  await expect(readback.getByRole("link", { name: "sample feed" })).toHaveAttribute("href", "/demo");
  await expect(readback.locator(".primary-button")).toHaveCount(0);
  const primaryBox = await primary.boundingBox();
  const readbackBox = await readback.boundingBox();
  expect(primaryBox && readbackBox).toBeTruthy();
  expect(readbackBox!.y).toBeGreaterThan(primaryBox!.y + primaryBox!.height - 1);
});
