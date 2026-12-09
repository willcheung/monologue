"use client";

import Link from "next/link";
import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";

export function AgentName({ id, name, workspaceId, editable, link = true }: {
  id: string; name: string; workspaceId: string; editable: boolean;
  link?: boolean;
}) {
  const router = useRouter();
  const [edit, setEdit] = useState<{ previous: string; draft: string } | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const editing = edit !== null;

  useEffect(() => {
    if (editing) {
      input.current?.select();
      restoreFocus.current = true;
    } else if (restoreFocus.current && !refreshing) {
      trigger.current?.focus();
      restoreFocus.current = false;
    }
  }, [editing, refreshing]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!edit || saving) return;
    const nextName = edit.draft.trim();
    if (!nextName) { setError("Enter an agent name."); input.current?.focus(); return; }
    if (nextName === edit.previous) { setEdit(null); return; }
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/agents/${encodeURIComponent(id)}/name`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-monologue-workspace": workspaceId },
        body: JSON.stringify({ name: nextName, previousName: edit.previous }),
      });
      if (!response.ok) {
        const body = await response.json();
        setError(body.error ?? "Couldn’t save the name. Try again.");
        return;
      }
      startTransition(() => router.refresh());
      setEdit(null);
    } catch {
      setError("Couldn’t save the name. Try again.");
    } finally {
      setSaving(false);
    }
  }

  if (!edit) return <div className="agent-name-row">
    <h2>{link ? <Link className="agent-profile-link" href={`/agents/${id}`}>{name}</Link> : name}</h2>
    {editable && (
      <button className="agent-edit-name" ref={trigger} type="button" disabled={refreshing}
        aria-label={`Edit name for ${name}`} title="Edit agent name"
        onClick={() => { setError(""); setEdit({ previous: name, draft: name }); }}>
        <Pencil size={14} aria-hidden="true" />
      </button>
    )}
  </div>;

  return <form className="agent-name-form" onSubmit={save} onKeyDown={event => {
    if (event.key === "Escape" && !saving) { event.preventDefault(); setEdit(null); }
  }}>
    <label htmlFor={`name-${id}`}>Agent name</label>
    <input id={`name-${id}`} ref={input} maxLength={100} required value={edit.draft} disabled={saving}
      onChange={event => { setEdit({ ...edit, draft: event.target.value }); setError(""); }} />
    <div><button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
      <button type="button" disabled={saving} onClick={() => setEdit(null)}>Cancel</button></div>
    {error && <small role="alert">{error}</small>}
  </form>;
}
