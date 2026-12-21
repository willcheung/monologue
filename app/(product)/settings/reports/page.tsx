import { Header } from "@/components/header";
import { WorkspaceReportSettings } from "@/components/workspace-report-settings";
import { db } from "@/lib/db";
import { requireWorkspacePage } from "@/lib/workspace-page";

export const dynamic = "force-dynamic";

const defaults = { emailEnabled: false, slackEnabled: false, slackChannel: null, hour: 9, timeZone: "America/Los_Angeles" };

export default async function ReportSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const context = await requireWorkspacePage("/settings/reports", params.workspaceId);
  const stored = await db.workspaceReportSettings.findUnique({ where: { workspaceId: context.workspace.id } });
  const owner = context.role === "owner";
  return <>
    <Header product signedIn={Boolean(context.user)} workspaceContext={context} />
    <main className="workspace-shell workspace-settings-shell">
      <section className="workspace-intro workspace-page-heading">
        <span className="kicker">{context.workspace.kind === "personal" ? "Personal" : context.workspace.name}</span>
        <h1>Morning email.</h1>
        <p>Get a morning brief of what your agents reported, including watched agents that haven&apos;t reported.</p>
      </section>
      <WorkspaceReportSettings
        initial={stored ? { emailEnabled: stored.emailEnabled, slackEnabled: stored.slackEnabled, slackChannel: stored.slackChannel, hour: stored.hour, timeZone: stored.timeZone } : defaults}
        workspaceId={context.workspace.id}
        owner={owner}
      />
    </main>
  </>;
}
