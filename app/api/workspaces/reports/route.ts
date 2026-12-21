import { getWorkspaceContext } from "@/lib/workspace";
import { saveReportSettings } from "@/lib/workspace-reports";
import { requireSameOrigin, workspaceFailure, workspaceJson } from "@/lib/workspace-http";
import { isCloudMode } from "@/lib/runtime";
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const context = await getWorkspaceContext(request.headers.get("x-monologue-workspace") ?? undefined);
    if (!context || (isCloudMode() && !context.user)) return workspaceJson({ error: "Sign in to manage reports." }, 401);
    const settings = await saveReportSettings(context.workspace.id, context.user?.id ?? null, await request.json().catch(() => null));
    return workspaceJson({ settings, deliveryLive: true });
  } catch (error) { return workspaceFailure(error); }
}
