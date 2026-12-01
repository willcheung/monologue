import { decodeFeedCursor, feedFilters, feedOptions, listFeedPage } from "@/lib/feed-page";
import { canReadWorkspace } from "@/lib/workspace";
import { workspaceJson } from "@/lib/workspace-http";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const workspaceId = params.get("workspaceId");
  if (!workspaceId) return workspaceJson({ error: "Choose a workspace." }, 400);
  if (!await canReadWorkspace(workspaceId)) return workspaceJson({ error: "Workspace unavailable." }, 404);
  if (params.get("view") === "filters") return workspaceJson(await feedOptions(workspaceId));
  const raw = params.get("cursor");
  const cursor = raw === null ? undefined : decodeFeedCursor(raw);
  if (cursor === null) return workspaceJson({ error: "Invalid feed cursor." }, 400);
  return workspaceJson(await listFeedPage(workspaceId, feedFilters(params), cursor));
}
