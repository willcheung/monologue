import { z } from "zod";
import { TRIAGE_STATES } from "@/lib/constants";
import { triageAction } from "@/lib/action-triage";
import { getWorkspaceContext } from "@/lib/workspace";
import { requireSameOrigin, workspaceFailure, workspaceJson } from "@/lib/workspace-http";
import { isCloudMode } from "@/lib/runtime";

const input = z.object({
  state: z.enum(TRIAGE_STATES).nullable(),
  onlyIfOpen: z.literal(true).optional(),
}).strict().refine(value => !value.onlyIfOpen || value.state === "dismissed");

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request);
    const workspaceId = request.headers.get("x-monologue-workspace");
    if (!workspaceId) return workspaceJson({ error: "Choose a workspace." }, 400);
    const context = await getWorkspaceContext(workspaceId);
    if (!context || context.workspace.id !== workspaceId) return workspaceJson({ error: "Workspace unavailable." }, 403);
    if (isCloudMode() && !context.user) return workspaceJson({ error: "Unauthorized" }, 401);
    const parsed = input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return workspaceJson({ error: "Choose resolved, dismissed, or undo." }, 400);
    const { id } = await params;
    const action = await triageAction(context.workspace.id, id, parsed.data.state, context.user?.id ?? null, parsed.data.onlyIfOpen);
    return workspaceJson({ success: true, action });
  } catch (error) {
    return workspaceFailure(error);
  }
}
