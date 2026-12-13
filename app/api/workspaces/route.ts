import type { NextRequest } from "next/server";
import { z } from "zod";
import { getWorkspaceContext } from "@/lib/workspace";
import { createSharedWorkspace, deleteSharedWorkspace } from "@/lib/workspace-service";
import { requireSameOrigin, workspaceFailure, workspaceJson } from "@/lib/workspace-http";
const schema = z.object({ name: z.string().trim().min(1).max(80) }).strict();
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const context = await getWorkspaceContext();
    if (!context?.user) return workspaceJson({ error: "Sign in to create a workspace." }, 401);
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return workspaceJson({ error: "Enter a workspace name (up to 80 characters)." }, 400);
    const workspace = await createSharedWorkspace(context.user.id, parsed.data.name);
    const response = workspaceJson({ workspace }, 201);
    response.cookies.set("monologue-workspace", workspace.id, { httpOnly: true, sameSite: "lax", secure: new URL(request.url).protocol === "https:", path: "/", maxAge: 31536000 });
    return response;
  } catch (error) { return workspaceFailure(error); }
}

const deletion = z.object({ confirmation: z.string().min(1).max(80) }).strict();

export async function DELETE(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const workspaceId = request.headers.get("x-monologue-workspace");
    if (!workspaceId) return workspaceJson({ error: "Choose a workspace." }, 400);
    const context = await getWorkspaceContext(workspaceId);
    if (!context?.user) return workspaceJson({ error: "Workspace unavailable. Refresh the list and try again." }, 401);
    if (context.workspace.id !== workspaceId) return workspaceJson({ error: "Workspace unavailable." }, 403);
    const parsed = deletion.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return workspaceJson({ error: "Enter the exact workspace name to confirm." }, 400);

    await deleteSharedWorkspace(workspaceId, context.user.id, parsed.data.confirmation);
    const response = workspaceJson({ success: true });
    if (request.cookies.get("monologue-workspace")?.value === workspaceId) {
      response.cookies.delete("monologue-workspace");
    }
    return response;
  } catch (error) { return workspaceFailure(error); }
}
