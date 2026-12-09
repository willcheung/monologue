import { deleteAgent } from "@/lib/agents";
import { getWorkspaceContext } from "@/lib/workspace";
import { requireSameOrigin, workspaceFailure, workspaceJson } from "@/lib/workspace-http";

export async function DELETE(request: Request, { params }: { params: Promise<{ agentId: string }> }) {
  try {
    requireSameOrigin(request);
    const workspaceId = request.headers.get("x-monologue-workspace");
    if (!workspaceId) return workspaceJson({ error: "Choose a workspace." }, 400);
    const context = await getWorkspaceContext(workspaceId);
    if (!context || context.workspace.id !== workspaceId) return workspaceJson({ error: "Workspace unavailable." }, 403);
    const { agentId } = await params;
    await deleteAgent(workspaceId, agentId, context.user?.id ?? null);
    return workspaceJson({ success: true });
  } catch (error) {
    return workspaceFailure(error);
  }
}
