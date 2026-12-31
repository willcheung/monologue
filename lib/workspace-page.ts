import "server-only";
import { notFound, redirect } from "next/navigation";
import { getWorkspaceContext } from "./workspace";

type WorkspacePage = "/feed" | "/recap" | "/agents" | `/agents/${string}` | "/settings/keys" | "/settings/workspace" | "/settings/reports";

// A shared link identifies a destination. Resolve its membership again after sign-in.
export async function requireWorkspacePage(
  path: WorkspacePage,
  requested: string | string[] | undefined,
  returnParams: Record<string, string | undefined> = {},
) {
  const workspaceId = (Array.isArray(requested) ? requested[0] : requested) || undefined;
  const context = await getWorkspaceContext(workspaceId);
  if (context) return context;
  if (workspaceId && await getWorkspaceContext()) notFound();

  // Only the page's own recognized parameters are carried through the callback.
  const query = new URLSearchParams();
  if (workspaceId) query.set("workspaceId", workspaceId);
  for (const [key, value] of Object.entries(returnParams)) {
    if (value !== undefined) query.set(key, value);
  }
  const next = query.size ? `${path}?${query}` : path;
  redirect(`/sign-in?next=${encodeURIComponent(next)}`);
}
