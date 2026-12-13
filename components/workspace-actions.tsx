"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { EllipsisVertical, Settings, Trash2, UserRoundPlus, UsersRound } from "lucide-react";
import { WorkspaceInviteForm } from "./workspace-invite-form";

export type ListedWorkspace = {
  id: string;
  name: string;
  label: string;
  kind: string;
  role: string;
  memberCount: number;
  pendingCount: number;
  activityLocked?: boolean;
};

export type WorkspaceAction = "invite" | "delete";

export function WorkspaceActions({ workspace, disabled, onAction }: {
  workspace: ListedWorkspace;
  disabled: boolean;
  onAction: (action: WorkspaceAction) => void;
}) {
  const [open, setOpen] = useState(false);
  const [tooltip, setTooltip] = useState(false);
  const [above, setAbove] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const optionsId = useId();
  const tooltipId = useId();
  const { id, label, memberCount } = workspace;
  const members = `/settings/workspace?workspaceId=${encodeURIComponent(id)}`;

  useEffect(() => {
    if (!open && !tooltip) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setOpen(false);
    }
    function dismiss(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setTooltip(false);
      if (open) {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", dismiss);
    };
  }, [open, tooltip]);

  return <div className="workspace-tools">
    <Link className="workspace-people" href={members} aria-label={`View members of ${label}`} aria-describedby={tooltipId}
      onPointerEnter={event => setTooltip(event.pointerType !== "touch")} onPointerLeave={() => setTooltip(false)}
      onFocus={event => setTooltip(event.currentTarget.matches(":focus-visible"))} onBlur={() => setTooltip(false)}>
      <UsersRound size={18} aria-hidden="true" />{memberCount}
      <span role="tooltip" hidden={!tooltip} id={tooltipId}>{memberCount === 1 ? "1 member has" : `${memberCount} members have`} access to this workspace</span>
    </Link>
    {workspace.role === "owner" && <>
      <button type="button" className="workspace-invite" aria-label={`Invite to ${label}`} aria-haspopup="dialog"
        disabled={disabled} onClick={() => onAction("invite")}>
        <UserRoundPlus size={17} aria-hidden="true" />Invite
      </button>
      <div className="workspace-more" ref={menu} onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
        <button ref={trigger} type="button" aria-label={`More actions for ${label}`} aria-expanded={open}
          aria-controls={open ? optionsId : undefined} disabled={disabled} onClick={event => {
            const rect = event.currentTarget.getBoundingClientRect();
            setAbove(window.innerHeight - rect.bottom < 120 && rect.top > 120);
            setOpen(!open);
          }}>
          <EllipsisVertical size={20} aria-hidden="true" />
        </button>
        {open && <div className="workspace-options" id={optionsId} data-above={above}>
          <Link href={members}><Settings size={16} aria-hidden="true" />Manage members</Link>
          <button type="button" aria-haspopup="dialog" onClick={() => {
            setOpen(false);
            trigger.current?.focus();
            onAction("delete");
          }}><Trash2 size={16} aria-hidden="true" />Delete workspace</button>
        </div>}
      </div>
    </>}
  </div>;
}

export function WorkspaceDialog({ workspace, action, paid, onClose, onDeleted }: {
  workspace: ListedWorkspace;
  action: WorkspaceAction;
  paid: boolean;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const descriptionId = useId();
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { id, name, label } = workspace;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  async function remove() {
    if (busy || confirmation !== name) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/workspaces", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "x-monologue-workspace": id },
        body: JSON.stringify({ confirmation }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        setError(data.error ?? "Couldn’t delete this workspace. Try again.");
        return;
      }
      dialog.current?.close();
      onDeleted();
    } catch {
      setError("Couldn’t confirm deletion. Refresh the list before trying again.");
    } finally {
      setBusy(false);
    }
  }

  return <dialog className="workspace-dialog" ref={dialog} aria-labelledby={headingId} aria-describedby={descriptionId}
    onCancel={event => { if (busy) event.preventDefault(); }} onClose={onClose}>
    {action === "invite" ? <>
      <h2 id={headingId}>Invite to <bdi>{label}</bdi></h2>
      <p id={descriptionId}>Your teammate will be able to see this workspace’s activity.</p>
      <WorkspaceInviteForm workspaceId={id} reservedSeats={workspace.memberCount + workspace.pendingCount}
        busy={busy} setBusy={setBusy} onClose={() => dialog.current?.close()} />
    </> : <form onSubmit={event => { event.preventDefault(); void remove(); }}>
      <h2 id={headingId}>Delete workspace?</h2>
      <div id={descriptionId}>
        {label !== name && <p><strong><bdi>{label}</bdi></strong></p>}
        <p><strong>Deletion is permanent.</strong> This removes the workspace and all its reports for everyone.
          Agents will disconnect and invite links will stop working. This can’t be undone.</p>
        {paid && <p>Your subscription won’t change.</p>}
      </div>
      <label className="workspace-field">
        <span>Type <strong><bdi>{name}</bdi></strong> to confirm.</span>
        <input autoComplete="off" autoCapitalize="off" spellCheck={false} required value={confirmation}
          disabled={busy} onChange={event => setConfirmation(event.target.value)} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="workspace-dialog-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
        <button className="primary-button workspace-delete" type="submit" disabled={busy || confirmation !== name}>
          {busy ? "Deleting…" : "Delete permanently"}
        </button>
      </div>
    </form>}
  </dialog>;
}
