import { billingEnabled } from "@/lib/billing-config";
import { billingUsage, paidQuantity, workspaceFeedAccess } from "@/lib/billing-access";
import { redirect } from "next/navigation";
import { Header } from "@/components/header";
import { WorkspaceList } from "@/components/workspace-list";
import { db } from "@/lib/db";
import { isCloudMode } from "@/lib/runtime";
import { getWorkspaceContext } from "@/lib/workspace";
import { pendingInvitationFilter } from "@/lib/workspace-service";
import { workspaceLabels } from "@/lib/workspace-labels";

export const dynamic = "force-dynamic";

export default async function WorkspacesPage() {
  if (!isCloudMode()) redirect("/feed");
  const context = await getWorkspaceContext();
  if (!context?.user) redirect("/sign-in?next=%2Fworkspaces");
  const userId = context.user.id;
  const billing = billingEnabled() ? await Promise.all([
    billingUsage(userId), db.billingAccount.findUnique({ where: { userId } }),
    Promise.all(context.workspaces.map(async workspace => [workspace.id, (await workspaceFeedAccess(workspace.id)).locked] as const)),
  ]) : null;
  const locked = new Map(billing?.[2]);
  const counts = await db.workspace.findMany({
    where: { id: { in: context.workspaces.map(workspace => workspace.id) } },
    select: { id: true, _count: { select: {
      members: true,
      invitations: { where: pendingInvitationFilter() },
    } } },
  });
  const seats = new Map(counts.map(row => [row.id, row._count]));
  const labels = workspaceLabels(context.workspaces);
  const workspaces = context.workspaces.map(workspace => ({
    id: workspace.id,
    name: workspace.name,
    label: labels.get(workspace.id) ?? workspace.name,
    kind: workspace.kind,
    role: workspace.ownerId === userId ? "owner" : "member",
    memberCount: seats.get(workspace.id)?.members ?? 0,
    pendingCount: workspace.ownerId === userId ? seats.get(workspace.id)?.invitations ?? 0 : 0,
    activityLocked: locked.get(workspace.id),
  }));

  return <>
    <Header product signedIn workspaceContext={context} />
    <main className="workspace-shell workspace-settings-shell">
      <header className="workspace-intro workspace-page-heading">
        <h1>Workspaces.</h1>
        <p>Your personal space and every team you belong to.</p>
      </header>
      <WorkspaceList workspaces={workspaces} billing={billing ? { owned: billing[0].workspaces, included: billing[0].includedWorkspaces, plus: paidQuantity(billing[1]) > 0 } : undefined} />
    </main>
  </>;
}
