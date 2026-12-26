import { setAgentWatchPaused } from "@/lib/agent-schedule";
import { getWorkspaceContext } from "@/lib/workspace";
import { requireSameOrigin, workspaceFailure, workspaceJson } from "@/lib/workspace-http";
import { isCloudMode } from "@/lib/runtime";

export async function POST(request: Request, { params }: { params: Promise<{ agentId: string }> }) {
  try {
    requireSameOrigin(request);
    const workspaceId = request.headers.get("x-monologue-workspace");
    if (!workspaceId) return workspaceJson({ error: "Choose a workspace." }, 400);
    const context = await getWorkspaceContext(workspaceId);
    if (!context || context.workspace.id !== workspaceId) return workspaceJson({ error: "Workspace unavailable." }, 403);
    if (isCloudMode() && !context.user) return workspaceJson({ error: "Unauthorized" }, 401);
    const { agentId } = await params;
    const schedule = await setAgentWatchPaused(context.workspace.id, agentId, context.user?.id ?? null, await request.json().catch(() => null));
    return workspaceJson({ schedule });
  } catch (error) {
    return workspaceFailure(error);
  }
}
