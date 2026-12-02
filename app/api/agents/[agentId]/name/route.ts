import { z } from "zod";
import { renameAgent } from "@/lib/agents";
import { getWorkspaceContext } from "@/lib/workspace";
import { requireSameOrigin, workspaceFailure, workspaceJson } from "@/lib/workspace-http";

const input = z.object({
  name: z.string().trim().min(1).max(100),
  previousName: z.string().min(1),
}).strict();

export async function PATCH(request: Request, { params }: { params: Promise<{ agentId: string }> }) {
  try {
    requireSameOrigin(request);
    const workspaceId = request.headers.get("x-monologue-workspace");
    if (!workspaceId) return workspaceJson({ error: "Choose a workspace." }, 400);
    const context = await getWorkspaceContext(workspaceId);
    if (!context || context.workspace.id !== workspaceId) return workspaceJson({ error: "Workspace unavailable." }, 403);
    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return workspaceJson({ error: "Enter a name between 1 and 100 characters." }, 400);
    const { agentId } = await params;
    const name = await renameAgent(context.workspace.id, agentId, context.user?.id ?? null, parsed.data.name, parsed.data.previousName);
    return workspaceJson({ name });
  } catch (error) { return workspaceFailure(error); }
}
