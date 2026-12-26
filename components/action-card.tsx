import type { Action } from "@prisma/client";
import Link from "next/link";
import { AlertCircle, ArrowUpRight, Clock3 } from "lucide-react";
import { ActionIcon } from "./action-icon";
import { categoryPresentation } from "@/lib/constants";
import { formatAmount } from "@/lib/receipt";
import { knownChange } from "@/lib/timeline";
import { utcTimeLabel } from "@/lib/use-browser-time";

export type TimelineAction = Pick<Action, "id" | "agentName" | "summary" | "category" | "status" | "system" | "project" | "value" | "currency" | "metadata"> & {
  occurredAt: Date | string;
  reportedByUser?: { name: string } | null;
  triageState?: string | null;
  attention?: string | null;
};

function timeLabel(date: Date | string, localTime: boolean) {
  if (!localTime) return utcTimeLabel(new Date(date));
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(date));
}

function summaryWithLeadingAction(summary: string) {
  const splitAt = summary.search(/\s/);
  if (splitAt === -1) return <strong>{summary}</strong>;
  return <><strong>{summary.slice(0, splitAt)}</strong>{summary.slice(splitAt)}</>;
}

export function ActionCard({ action, queryString = "", basePath = "/feed", localTime = false }: { action: TimelineAction; queryString?: string; basePath?: string; localTime?: boolean }) {
  const href = `${basePath}?${queryString ? `${queryString}&` : ""}action=${encodeURIComponent(action.id)}`;
  const category = categoryPresentation(action.category);
  const change = knownChange(action.metadata);
  const exceptionalStatus = action.status === "failed" || action.status === "pending";
  const surfaceClass = ["timeline-surface", change ? "has-change" : "", action.status === "failed" ? "is-failed" : "", action.status === "pending" ? "is-pending" : ""].filter(Boolean).join(" ");

  return (
    <Link href={href} prefetch={false} scroll={false} className="timeline-event">
      <time className="timeline-time" dateTime={new Date(action.occurredAt).toISOString()}>{timeLabel(action.occurredAt, localTime)}</time>
      <span className={`timeline-node timeline-node-${action.status}`}>
        <ActionIcon category={action.category} />
      </span>
      <div className={surfaceClass}>
        <div className="timeline-main">
          <div className="timeline-topline">
            <strong>{action.agentName}</strong>
            {action.reportedByUser && <span className="action-person">{action.reportedByUser.name}</span>}
            <span className="category-label">{category.label}</span>
            {exceptionalStatus && <span className={`status status-${action.status}`}>
              {action.status === "failed" ? <AlertCircle size={12} /> : <Clock3 size={12} />}{action.status}
            </span>}
            {(action.triageState === "resolved" || action.triageState === "dismissed") &&
              <span className="triage-tag">{action.triageState}</span>}
          </div>
          <p>{summaryWithLeadingAction(action.summary)}</p>
          {change && <div className="inline-action-change"><del>{change.before}</del><i>→</i><b>{change.after}</b></div>}
          <div className="timeline-meta">
            <span>{action.system}</span>
            {action.project && <><i>·</i><span>{action.project}</span></>}
            {action.value != null && <><i>·</i><span className="amount">{formatAmount(action.value, action.currency)}</span></>}
          </div>
        </div>
        <ArrowUpRight className="timeline-arrow" size={17} />
      </div>
    </Link>
  );
}
