import { expect, test } from "@playwright/test";

test("renames one of two same-named agents inline and updates its existing receipt", async ({ page }) => {
  const roster = "/agents?workspaceId=dev-studio";
  await page.goto(roster);
  const card = page.getByRole("article").filter({ has: page.getByRole("link", { name: "Codex", exact: true }) }).filter({ hasText: "Alex" });
  const edit = card.getByRole("button", { name: "Edit name for Codex" });
  await expect(edit).toBeVisible();
  const title = (await card.getByRole("heading", { name: "Codex" }).boundingBox())!;
  const pencil = (await edit.boundingBox())!;
  const owner = (await card.getByText("Alex", { exact: true }).boundingBox())!;
  expect(pencil.x - (title.x + title.width)).toBeGreaterThanOrEqual(0);
  expect(pencil.x - (title.x + title.width)).toBeLessThanOrEqual(8);
  expect(Math.abs((pencil.y + pencil.height / 2) - (title.y + title.height / 2))).toBeLessThan(2);
  expect(owner.y).toBeGreaterThanOrEqual(pencil.y + pencil.height);
  await edit.click();
  const input = page.getByRole("textbox", { name: "Agent name" });
  await expect(input).toBeFocused();
  await input.fill("Discard me");
  await input.press("Escape");
  await expect(edit).toBeFocused();
  await edit.click();
  await input.fill("Studio assistant");
  await input.press("Enter");
  const renamed = page.getByRole("link", { name: "Studio assistant", exact: true });
  await expect(renamed).toHaveAttribute("href", "/agents/dev-alex-agent");
  try {
    await page.reload();
    await expect(renamed).toBeVisible();
    const teammate = page.getByRole("article").filter({ hasText: "Maya" });
    await expect(teammate.getByRole("link", { name: "Codex" })).toBeVisible();
    await expect(teammate.getByRole("button", { name: /Edit name/ })).toHaveCount(0);
    await page.goto("/feed?workspaceId=dev-studio&agent=Studio+assistant");
    const receipt = page.getByRole("link", { name: /Studio assistant.*Sent the approved proposal/ });
    await expect(receipt).toHaveAttribute("href", /action=dev-action-alex/);
    await receipt.click();
    await expect(page.getByRole("dialog").getByText("Studio assistant", { exact: true })).toBeVisible();
  } finally {
    await page.goto(roster);
    await page.getByRole("button", { name: "Edit name for Studio assistant" }).click();
    await input.fill("Codex");
    await input.press("Enter");
    await expect(edit).toBeVisible();
  }
});
