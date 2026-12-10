"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

export function DeleteAgentButton({ agentId, workspaceId, name }: {
  agentId: string; workspaceId: string; name: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const headingId = useId();
  const detailId = useId();
  const [deleting, setDeleting] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState("");

  async function deleteAgent() {
    if (pending.current) return;
    pending.current = true;
    setDeleting(true);
    setError("");
    try {
      const response = await fetch("/api/agents/" + encodeURIComponent(agentId), {
        method: "DELETE",
        headers: { "x-monologue-workspace": workspaceId },
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(data?.error ?? "Could not delete this agent. Try again.");
        return;
      }
      dialog.current?.close();
      document.getElementById("my-agents-heading")?.focus();
      startTransition(() => router.refresh());
    } catch {
      setError("Could not confirm deletion. Try again.");
    } finally {
      pending.current = false;
      setDeleting(false);
    }
  }

  return <>
    <button className="agent-delete-trigger" type="button" aria-label={"Delete " + name} disabled={refreshing} onClick={() => {
      setError("");
      dialog.current?.showModal();
    }}>Delete agent</button>
    <dialog className="agent-delete-dialog" ref={dialog} aria-labelledby={headingId} aria-describedby={detailId}
      onCancel={event => { if (pending.current) event.preventDefault(); }}>
      <h2 id={headingId}>Delete {name}?</h2>
      <p id={detailId}>This stops new reports from this agent. Past reports you can read stay in the feed.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="agent-delete-actions">
        <button className="secondary-button" type="button" disabled={deleting} onClick={() => dialog.current?.close()}>Cancel</button>
        <button className="primary-button" type="button" disabled={deleting} onClick={deleteAgent}>{deleting ? "Deleting…" : "Delete agent"}</button>
      </div>
    </dialog>
  </>;
}
