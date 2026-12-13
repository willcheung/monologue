"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { InvitationEmailStatus } from "@/lib/invitation-email";
import { WORKSPACE_MEMBER_LIMIT } from "@/lib/workspace-limits";

type Receipt = {
  invitation: { id: string; email: string };
  inviteUrl: string;
  emailStatus: InvitationEmailStatus;
};

export function WorkspaceInviteForm({ workspaceId, reservedSeats, busy, setBusy, cancelledId, onClose }: {
  workspaceId: string;
  reservedSeats: number;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  cancelledId?: string;
  onClose?: () => void;
}) {
  const router = useRouter();
  const link = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const full = reservedSeats >= WORKSPACE_MEMBER_LIMIT;
  const inDialog = Boolean(onClose);
  if (receipt && receipt.invitation.id === cancelledId) setReceipt(null);

  useEffect(() => {
    if (inDialog && receipt) link.current?.focus();
  }, [inDialog, receipt]);

  async function invite() {
    if (busy || full) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/workspaces/members", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-monologue-workspace": workspaceId },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error ?? "Could not invite this person.");
        if (response.status === 409) router.refresh();
        return;
      }
      setReceipt(data);
      setCopied(false);
      setEmail("");
      router.refresh();
    } catch {
      setError("Couldn’t confirm the invitation. Check the member list before trying again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!receipt) return;
    setError("");
    try {
      await navigator.clipboard.writeText(receipt.inviteUrl);
      setCopied(true);
    } catch {
      setCopied(false);
      link.current?.focus();
      link.current?.select();
      setError("Copy the selected link to share it.");
    }
  }

  return <>
    {(!inDialog || (!receipt && !full)) && <form className="workspace-inline-form" onSubmit={event => {
      event.preventDefault();
      void invite();
    }}>
      <label className="workspace-field">Invite by email
        <input type="email" required maxLength={254} placeholder="teammate@example.com" value={email}
          disabled={busy || full} onChange={event => setEmail(event.target.value)} />
      </label>
      <button className="primary-button" disabled={busy || full}>{inDialog && busy ? "Inviting…" : "Invite teammate"}</button>
    </form>}
    {full && (!inDialog || !receipt) && <p className="workspace-feature-note" role="status">
      All three places are reserved. Cancel an invitation or remove a member to invite someone else.
    </p>}
    {receipt && <div className="workspace-invite-receipt">
      <p role="status">{receipt.emailStatus === "sent"
        ? `Invitation sent to ${receipt.invitation.email}. You can also share the link below.`
        : receipt.emailStatus === "unconfirmed"
          ? "Invitation created, but we couldn’t confirm the email was sent. Share the link below."
          : "Invitation created. Share this link with your teammate."} It works only for their invited email and expires in seven days.</p>
      <input ref={link} aria-label="Invitation link" readOnly value={receipt.inviteUrl} />
      <button type="button" className="quiet-button" onClick={copyLink}>{copied ? "Copied" : "Copy link"}</button>
      {!inDialog && <Link href={receipt.inviteUrl}>Open invitation</Link>}
    </div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {onClose && <div className="workspace-dialog-actions">
      {!busy && <Link className="quiet-button" href={`/settings/workspace?workspaceId=${encodeURIComponent(workspaceId)}`}>Manage members</Link>}
      <button className="secondary-button" type="button" disabled={busy} onClick={onClose}>{receipt ? "Done" : "Close"}</button>
    </div>}
  </>;
}
