import { expect, test } from "@playwright/test";

test("confirms agent deletion, removes its card, and keeps its past reports", async ({ page, baseURL }, testInfo) => {
  const name = "Delete fixture " + testInfo.project.name;
  // Kept reports must not appear in the shared workspace fixtures used by the other tests.
  const setup = await page.request.post("/api/workspaces", {
    headers: { origin: baseURL! }, data: { name },
  });
  expect(setup.status()).toBe(201);
  const { workspace: { id: workspaceId } } = await setup.json();
  const summary = name + " reported a change.";
  const headers = { origin: baseURL!, "x-monologue-workspace": workspaceId };
  const connection = await page.request.post("/api/keys", { headers, data: { name } });
  expect(connection.status()).toBe(201);
  const { key } = await connection.json();
  const report = await page.request.post("/api/actions", {
    headers: { Authorization: "Bearer " + key.key },
    data: { agentName: name, verb: "Updated", summary, category: "other", status: "completed", system: "Fixture" },
  });
  expect(report.status()).toBe(201);

  await page.goto("/agents?workspaceId=" + workspaceId);
  const remove = page.getByRole("button", { name: "Delete " + name });
  await remove.click();
  const confirmation = page.getByRole("dialog", { name: "Delete " + name + "?" });
  await expect(confirmation.getByRole("button", { name: "Cancel" })).toBeFocused();
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(remove).toBeVisible();

  await remove.click();
  await confirmation.getByRole("button", { name: "Delete agent", exact: true }).click();
  await expect(remove).toHaveCount(0);
  await page.reload();
  await expect(remove).toHaveCount(0);
  await expect(page.getByRole("heading", { name: name, exact: true })).toHaveCount(0);
  await page.goto("/feed?workspaceId=" + workspaceId);
  await expect(page.getByRole("link", { name: summary })).toBeVisible();
});
