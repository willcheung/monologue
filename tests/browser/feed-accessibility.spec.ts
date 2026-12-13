import { expect, test, type Page } from "@playwright/test";
import axe from "axe-core";

async function checkPage(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.addScriptTag({ content: axe.source });
  const problems = await page.evaluate(async () => {
    const engine = (window as typeof window & { axe: typeof axe }).axe;
    const result = await engine.run({ exclude: [["nextjs-portal"]] }, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return result.violations.map(rule => ({
      rule: rule.id, nodes: rule.nodes.map(node => [node.target, node.failureSummary]),
    }));
  });
  expect(problems, page.url()).toEqual([]);
}

test("the feed passes automated accessibility checks", async ({ page }) => {
  await page.goto("/feed?workspaceId=dev-studio");
  await expect(page.locator(".timeline-event")).toHaveCount(3);
  await checkPage(page);
});

test("the receipt passes automated accessibility checks", async ({ page }) => {
  await page.goto("/feed?workspaceId=dev-studio&action=dev-action-alex");
  await expect(page.getByRole("dialog")).toBeVisible();
  await checkPage(page);
});

test("the recap passes automated accessibility checks", async ({ page }) => {
  await page.goto("/recap?workspaceId=dev-studio");
  await expect(page.locator(".sketch-count")).toHaveCount(7);
  await checkPage(page);
});
