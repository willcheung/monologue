import { expect, type APIRequestContext } from "@playwright/test";

// Each scenario owns its reports, even when desktop and mobile share a server.
export async function reportingWorkspace(request: APIRequestContext, origin: string, name: string) {
  const setup = await request.post("/api/workspaces", { headers: { origin }, data: { name } });
  expect(setup.status()).toBe(201);
  const { workspace } = await setup.json();
  const connection = await request.post("/api/keys", {
    headers: { origin, "x-monologue-workspace": workspace.id }, data: { name },
  });
  expect(connection.status()).toBe(201);
  const { key } = await connection.json();
  return { workspaceId: workspace.id as string, headers: { Authorization: `Bearer ${key.key}` } };
}
