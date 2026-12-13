import { redirect } from "next/navigation";
import { Header } from "@/components/header";
import { WorkspaceManager } from "@/components/workspace-manager";
import { db } from "@/lib/db";
import { requireWorkspacePage } from "@/lib/workspace-page";
import { workspaceLabels } from "@/lib/workspace-labels";
import { pendingInvitationFilter } from "@/lib/workspace-service";

export const dynamic = "force-dynamic";

export default async function WorkspaceSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const context = await requireWorkspacePage("/settings/workspace", params.workspaceId);
  if (!context.user || context.workspace.kind === "personal") redirect("/workspaces");
  const { workspace } = context;
  const owner = context.role === "owner";
  const label = workspaceLabels(context.workspaces).get(workspace.id) ?? workspace.name;
  const pending = { workspaceId: workspace.id, ...pendingInvitationFilter() };
  // Only the owner needs invitees’ email addresses. Other members see a seat count.
  const [members, waiting] = await Promise.all([
    db.workspaceMember.findMany({
      where: { workspaceId: workspace.id },
      include: { user: { select: { name: true, email: true } } },
      orderBy: [{ role: "desc" }, { joinedAt: "asc" }],
    }),
    owner
      ? db.workspaceInvitation.findMany({ where: pending, select: { id: true, email: true } })
      : db.workspaceInvitation.count({ where: pending }),
  ]);
  const invitationCount = typeof waiting === "number" ? waiting : waiting.length;

  return <>
    <Header product signedIn workspaceContext={context} />
    <main className="workspace-shell workspace-settings-shell">
      <section className="workspace-intro workspace-page-heading">
        <span className="kicker">Shared workspace</span>
        <h1>{label + "."}</h1>
        <p>One feed for the things your team’s assistants did.</p>
      </section>
      <WorkspaceManager key={workspace.id} workspace={workspace} owner={owner}
        members={members.map(member => ({ userId: member.userId, role: member.role, ...member.user }))}
        invitations={typeof waiting === "number" ? [] : waiting}
        reservedSeats={members.length + invitationCount} />
    </main>
  </>;
}
