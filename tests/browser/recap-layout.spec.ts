import { expect, test } from "@playwright/test";

test("recap pairs the hand-drawn charts on desktop and stacks them on mobile with one stats row", async ({ page, isMobile }, testInfo) => {
  await page.setExtraHTTPHeaders({ "x-vercel-ip-timezone": "UTC" });
  await page.goto("/recap?workspaceId=browser-activity");
  const activity = page.getByRole("region", { name: "Your agents’ activity", exact: true });
  const month = activity.getByRole("region", { name: "Last 28 days", exact: true });
  const week = activity.getByRole("region", { name: "Last 7 days", exact: true });
  await expect(activity.getByRole("definition")).toHaveCount(3);
  await expect(activity.getByRole("definition").last()).toHaveText("6 days");
  await expect(activity.getByText("active days", { exact: true })).toHaveCount(0);
  await expect(activity.locator(".activity-total dd")).toHaveText("188");
  await expect(page.getByText("actions completed this week", { exact: true })).toHaveCount(0);
  await expect(month.getByRole("button", { name: "Share activity", exact: true })).toHaveCount(1);
  await expect(week.getByRole("button", { name: "Share weekly recap", exact: true })).toHaveCount(1);
  await expect(month.locator(".activity-sketch path").first()).toBeVisible();
  const weekLabels = month.locator(".activity-week-labels > span");
  await expect(weekLabels.first().locator("span")).toHaveCount(2);
  expect(await weekLabels.evaluateAll(labels => labels.every(label => {
    const [month, day] = Array.from(label.children, part => part.getBoundingClientRect());
    return month.bottom <= day.top;
  }))).toBe(true);
  await expect(week.getByRole("img")).toBeVisible();
  await expect(week.locator(".sketch-count")).toHaveCount(7);
  // The second agent has one more report. Ranking must not renumber the legend.
  await expect(week.locator(".sketch-chart-legend span")).toHaveText(["Fixture agent #2", "Fixture agent #1"]);
  await page.evaluate(() => document.fonts.ready);

  for (const width of isMobile ? [390, 320] : [1280, 1024, 851, 850, 768]) {
    await page.setViewportSize({ width, height: 900 });
    const monthly = (await month.boundingBox())!;
    const weekly = (await week.boundingBox())!;
    if (width > 850) {
      expect(Math.abs(monthly.y - weekly.y)).toBeLessThan(1);
      expect(weekly.x).toBeGreaterThanOrEqual(monthly.x + monthly.width);
      expect(weekly.width).toBeGreaterThan(monthly.width);
    } else {
      expect(weekly.y).toBeGreaterThanOrEqual(monthly.y + monthly.height);
      expect(Math.abs(monthly.x - weekly.x)).toBeLessThan(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const legend = month.locator(".activity-legend-bands");
    expect(await legend.evaluate(element => [...element.querySelectorAll("span")].every(label => label.scrollHeight <= element.clientHeight && label.scrollWidth <= label.clientWidth))).toBe(true);
    const activeDays = activity.getByRole("definition").last();
    expect(await activeDays.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    // Scaling the weekly SVG must not make adjacent date labels run together.
    const dates = await week.locator(".sketch-date").evaluateAll(labels => labels.map(label => {
      const { x, right } = label.getBoundingClientRect();
      return { x, right };
    }));
    dates.slice(1).forEach((date, index) => expect(date.x).toBeGreaterThan(dates[index].right));
    await activity.screenshot({ path: testInfo.outputPath(`recap-${width}.png`), style: ".site-header { visibility: hidden; }" });
  }
});

test("homepage chart labels and swatches stay legible at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto("/");
  const activity = page.getByRole("region", { name: "Your agents’ activity", exact: true });
  const week = activity.getByRole("region", { name: "Last 7 days", exact: true });
  const dates = week.locator(".sketch-date");
  await expect(dates).toHaveCount(7);
  await page.evaluate(() => document.fonts.ready);
  const boxes = await dates.evaluateAll(labels => labels.map(label => {
    const { left, right } = label.getBoundingClientRect();
    return { left, right };
  }));
  boxes.slice(1).forEach((box, index) => expect(box.left).toBeGreaterThan(boxes[index].right));
  expect(boxes[0].left).toBeGreaterThan(0);
  expect(boxes[6].right).toBeLessThan(320);

  const bands = activity.getByRole("group", { name: "Completed actions per day" });
  await expect(bands.locator("svg")).toHaveCount(5);
  const zeroSwatch = bands.locator("svg").first();
  await expect(zeroSwatch.locator('path[stroke="none"]')).toHaveCount(1);
  const hatches = bands.locator('.activity-legend-bands > span:not(:first-child) svg g > path:first-child');
  await expect(hatches).toHaveCount(4);
  const hatchColors = await hatches.evaluateAll(paths => paths.map(path => path.getAttribute("stroke")));
  expect(new Set(hatchColors).size).toBe(4);
  expect(hatchColors).not.toContain("none");
  expect(await hatches.evaluateAll(paths => paths.every(path => path.getAttribute("fill") === "none" && /^M.*M/.test(path.getAttribute("d") ?? "")))).toBe(true);
  expect(await bands.locator(".activity-legend-bands > span").evaluateAll(items => items.every(item => {
    const swatch = item.querySelector("svg")!.getBoundingClientRect();
    const label = document.createRange();
    label.selectNode(item.lastChild!);
    const text = label.getBoundingClientRect();
    return swatch.width === 20 && swatch.height === 20 && swatch.bottom <= text.top &&
      Math.abs(swatch.x + swatch.width / 2 - text.x - text.width / 2) < 1;
  }))).toBe(true);
});
