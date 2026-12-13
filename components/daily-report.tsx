import Link from "next/link";
import type { dailyWorkspaceReport } from "@/lib/workspace-reports";
import { feedHref } from "@/lib/feed-query";

export function DailyReport({ report, workspaceId, shared }: { report: Awaited<ReturnType<typeof dailyWorkspaceReport>>; workspaceId: string; shared: boolean }) {
  const feed = feedHref(workspaceId, report.range);
  const total = report.completed + report.attention;
  return <section id="daily-report" className="daily-report-preview" aria-label="Daily report">
    <div className="workspace-section-heading"><h2>The last 24 hours.</h2><Link href={feedHref(workspaceId)}>Open full feed →</Link></div>
    <div className="daily-report-totals">
      <Link href={feedHref(workspaceId, { ...report.range, status: "completed" })}><strong>{report.completed}</strong> completed</Link>
      <Link href={feedHref(workspaceId, { ...report.range, status: "attention" })}><strong>{report.attention}</strong> {report.attention === 1 ? "needs" : "need"} attention</Link>
      {shared && <span><strong>{report.people}</strong> {report.people === 1 ? "person" : "people"}</span>}
    </div>
    {total > report.actions.length && <p className="daily-report-more">Showing the latest {report.actions.length}. <Link href={feed}>View all {total} actions →</Link></p>}
    {report.actions.length ? <ul>{report.actions.map(action => <li key={action.id}>
      <div><strong>{action.agentName}</strong><span>{shared ? `${action.reportedByUser?.name ?? "Member not recorded"} · ` : ""}{action.system}{action.status !== "completed" ? ` · ${action.status}` : ""}</span></div>
      <p>{action.summary}</p><Link href={`${feed}&action=${encodeURIComponent(action.id)}`}>View reported action →</Link>
    </li>)}</ul> : <p>No reported activity in the last 24 hours.</p>}
    <p className="daily-report-footer">Based on activity reported by your agents. Outcomes are not independently verified.</p>
  </section>;
}
