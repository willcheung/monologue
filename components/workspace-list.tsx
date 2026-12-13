"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { WorkspaceActions, WorkspaceDialog, type ListedWorkspace, type WorkspaceAction } from "./workspace-actions";

function focusNotice(element: HTMLParagraphElement | null) {
  element?.focus();
}

export function WorkspaceList({ workspaces, billing }: { workspaces: ListedWorkspace[]; billing?: { owned: number; included: number; plus: boolean } }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [dialog, setDialog] = useState<{ id: string; action: WorkspaceAction } | null>(null);
  const [deleted, setDeleted] = useState("");
  const [error, setError] = useState("");
  const target = dialog && workspaces.find(workspace =>
    workspace.id === dialog.id && workspace.kind === "shared" && workspace.role === "owner");
  const disabled = busy || refreshing;

  async function change(body: { workspaceId: string } | { name: string }) {
    if (disabled) return;
    setDeleted("");
    setBusy(true);
    setError("");
    try {
      const selecting = "workspaceId" in body;
      const response = await fetch(selecting ? "/api/workspaces/select" : "/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not update your workspaces.");
      const path = selecting ? "/feed" : "/settings/workspace";
      const id = selecting ? body.workspaceId : data.workspace.id;
      router.push(`${path}?workspaceId=${encodeURIComponent(id)}`);
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not update your workspaces.");
    } finally {
      setBusy(false);
    }
  }

  function openDialog(id: string, action: WorkspaceAction) {
    setDeleted("");
    setError("");
    setDialog({ id, action });
  }

  const atLimit = billing && !billing.plus && billing.owned >= billing.included;
  return <>
    {atLimit ? <p className="workspace-feature-note" id="workspace-create">You’ve used your included workspaces. <Link href="/settings/subscription">Review upgrade</Link></p> : <form id="workspace-create" className="workspace-inline-form workspace-create-form" onSubmit={event => {
      event.preventDefault();
      void change({ name });
    }}>
      <label className="workspace-field">Workspace name
        <input required maxLength={80} placeholder="e.g. Studio team" value={name} onChange={event => setName(event.target.value)} disabled={disabled} />
      </label>
      <button className="primary-button" disabled={disabled}>Create workspace</button>
    </form>}
    <p className="workspace-feature-note">{billing && !billing.plus ? `${Math.min(billing.owned, billing.included)} of ${billing.included} owned workspaces used. ` : ""}Each shared workspace supports up to three people, including the owner.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {deleted && <p className="workspace-deleted" tabIndex={-1} role="status"
      ref={focusNotice}>Deleted <strong><bdi>{deleted}</bdi></strong>.</p>}
    <ul className="workspace-list" aria-label="Your workspaces" aria-busy={refreshing}>
      {workspaces.map(workspace => {
        const personal = workspace.kind === "personal";
        const { label } = workspace;
        return <li key={workspace.id} className="workspace-list-row">
          <div>
            <div className="workspace-list-title">
              <h2><bdi>{label}</bdi></h2>
              <span className="workspace-plan">{personal ? "Private" : "Shared"}</span>
            </div>
            <p>{workspace.activityLocked ? "Activity locked · " : ""}{personal ? "Just for you" : workspace.role === "owner" ? "Owner" : "Member"}</p>
          </div>
          <div className="workspace-list-actions">
            <button type="button" className="quiet-button" disabled={disabled} aria-label={`Open ${label}`}
              onClick={() => void change({ workspaceId: workspace.id })}>
              Open workspace <span aria-hidden="true">→</span>
            </button>
            {workspace.kind === "shared" && <WorkspaceActions workspace={workspace} disabled={disabled}
              onAction={action => openDialog(workspace.id, action)} />}
          </div>
        </li>;
      })}
    </ul>
    {dialog && target && <WorkspaceDialog workspace={target} action={dialog.action} paid={Boolean(billing?.plus)}
      onClose={() => setDialog(null)}
      onDeleted={() => {
        setDialog(null);
        setDeleted(target.label);
        startTransition(() => router.refresh());
      }} />}
  </>;
}
