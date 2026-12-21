import { decodeFeedCursor, feedOptions, listFeedPage } from "@/lib/feed-page";
import { feedFilters } from "@/lib/feed-query";
import { workspaceFeedAccess } from "@/lib/billing-access";
import { canReadWorkspace } from "@/lib/workspace";
import { workspaceJson } from "@/lib/workspace-http";
import { loadMorningBrief } from "@/lib/morning-brief";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const workspaceId = params.get("workspaceId");
  if (!workspaceId) return workspaceJson({ error: "Choose a workspace." }, 400);
  if (!await canReadWorkspace(workspaceId)) return workspaceJson({ error: "Workspace unavailable." }, 404);
  if (params.get("view") === "filters") return workspaceJson(await feedOptions(workspaceId));
  if (params.get("view") === "brief") {
    return workspaceJson(await loadMorningBrief(workspaceId, await workspaceFeedAccess(workspaceId), { timeZone: params.get("timeZone") }));
  }
  const raw = params.get("cursor");
  const cursor = raw === null ? undefined : decodeFeedCursor(raw);
  if (cursor === null) return workspaceJson({ error: "Invalid feed cursor." }, 400);
  return workspaceJson(await listFeedPage(workspaceId, feedFilters(params), await workspaceFeedAccess(workspaceId), cursor));
}
