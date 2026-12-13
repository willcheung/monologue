"use client";

import type { Prisma } from "@prisma/client";
import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, X } from "lucide-react";
import { ActionIcon } from "./action-icon";
import { categoryPresentation } from "@/lib/constants";
import { useBrowserTime, utcTimestamp } from "@/lib/use-browser-time";
import { formatAmount, isReceiptLink } from "@/lib/receipt";
import type { detailFields } from "@/lib/timeline";

function dateTime(date: Date, localTime: boolean) {
  if (!localTime) return utcTimestamp(new Date(date));
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(new Date(date));
}

function metadataLabel(key: string) {
  return key.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").replace(/\burl\b/gi, "URL").replace(/^./, (letter) => letter.toUpperCase());
}

function metadataLinkLabel(key: string) {
  const subject = metadataLabel(key).replace(/\s+URL$/i, "").trim();
  return subject ? `Open ${subject.toLowerCase()}` : "Open link";
}

function metadataValue(value: unknown) {
  if (value === null) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

type Receipt = Prisma.ActionGetPayload<{ select: typeof detailFields }>;
type Detail = Omit<Receipt, "reportedByUser"> & { reportedByUser?: Receipt["reportedByUser"] };

function ReceiptLink({ workspaceId, actionId }: { workspaceId: string; actionId: string }) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");
  async function copy() {
    // Keep the sender's search, other filters and the destination URL out of the link.
    const url = new URL("/feed", window.location.origin);
    url.search = new URLSearchParams({ workspaceId, action: actionId }).toString();
    try {
      await navigator.clipboard.writeText(url.href);
      setManual("");
      setCopied(true);
    } catch {
      setCopied(false);
      setManual(url.href);
    }
  }
  return <div className="receipt-link">
    <button type="button" onClick={copy}>
      {copied ? <Check size={16} /> : <Copy size={16} />}
      <span aria-live="polite">{copied ? "Link copied" : "Copy receipt link"}</span>
    </button>
    {manual && <label><span role="status">Select and copy the receipt link</span>
      <input readOnly value={manual} onFocus={event => event.currentTarget.select()} />
    </label>}
  </div>;
}

export function ActionDetail({ action, closeHref, workspaceId }: { action: Detail; closeHref: string; workspaceId?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    close.current?.focus({ preventScroll: true });
    return () => element.close();
  }, []);
  const localTime = useBrowserTime();
  const category = categoryPresentation(action.category);
  const rows = [
    ["Agent", action.agentName], ["Reported by", action.reportedByUser?.name],
    ["Verb", action.verb], ["System", action.system], ["Project", action.project],
    ["Status", action.status], ["Time", dateTime(action.occurredAt, localTime)],
    ["Object", [action.objectType, action.objectName].filter(Boolean).join(" · ") || null],
    ["Amount", action.value != null ? formatAmount(action.value, action.currency) : null],
    ["Source", action.source.replace("_", " ")],
  ].filter(([, value]) => value);
  const metadata = action.metadata && typeof action.metadata === "object" && !Array.isArray(action.metadata)
    ? Object.entries(action.metadata)
    : [];

  return (
    <dialog ref={dialog} className="drawer-layer" role="dialog" aria-label="Action details"
      onCancel={event => { event.preventDefault(); close.current?.click(); }}>
      <Link className="drawer-scrim" href={closeHref} replace scroll={false} tabIndex={-1} aria-label="Close details" />
      <aside className="drawer">
        <div className="drawer-header"><span>Action details</span><Link ref={close} href={closeHref} replace scroll={false} aria-label="Close"><X /></Link></div>
        <div className="drawer-title"><ActionIcon category={action.category} /><div><span className="eyebrow">{category.label}</span><h2>{action.summary}</h2></div></div>
        {workspaceId && <ReceiptLink key={action.id} workspaceId={workspaceId} actionId={action.id} />}
        <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className={label === "Status" ? `detail-status ${action.status}` : ""}>{value}</dd></div>)}</dl>
        {isReceiptLink(action.url) && <a className="external-link" href={action.url} target="_blank" rel="noreferrer">Open in {action.system}<ExternalLink size={16} /></a>}
        {metadata.length > 0 && <div className="metadata">
          <span>More details</span>
          <dl className="metadata-list">{metadata.map(([key, value]) => <div key={key}>
            <dt>{metadataLabel(key)}</dt>
            <dd>{isReceiptLink(value)
              ? <a href={value} target="_blank" rel="noreferrer">{metadataLinkLabel(key)} <ExternalLink size={13} /></a>
              : metadataValue(value)}
            </dd>
          </div>)}</dl>
        </div>}
      </aside>
    </dialog>
  );
}
