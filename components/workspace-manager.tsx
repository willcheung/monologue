"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { WorkspaceInviteForm } from "./workspace-invite-form";
import { WORKSPACE_MEMBER_LIMIT } from "@/lib/workspace-limits";

type Member = { userId: string; role: string; name: string; email: string };
type Invitation = { id: string; email: string };

export function WorkspaceManager({ workspace, members, invitations, owner, reservedSeats }: {
  workspace: { id: string; name: string; kind: string; plan: string };
  members: Member[];
  invitations: Invitation[];
  owner: boolean;
  reservedSeats: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cancelledInvite, setCancelledInvite] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);

  async function remove(url: string, body: object) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "x-monologue-workspace": workspace.id },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not save this change.");
      router.refresh();
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save this change.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return <div className="workspace-settings">
    {error && <p className="form-error" role="alert">{error}</p>}
    <section className="workspace-section">
      <div className="workspace-section-heading">
        <div>
          <h2>Your people.</h2>
          <p>Everyone here can see this workspace&apos;s reported activity.</p>
        </div>
        <span className="workspace-seat-count">{reservedSeats} / {WORKSPACE_MEMBER_LIMIT} seats · Free</span>
      </div>
      <div className="workspace-members">
        {members.map(member => <div key={member.userId} className="workspace-member">
          <span className="workspace-person-avatar" aria-hidden="true">{member.name.slice(0, 1)}</span>
          <div><strong>{member.name}</strong><small>{member.email}</small></div>
          <span className="workspace-member-role">{member.role === "owner" ? "Owner" : "Member"}</span>
          {owner && member.role !== "owner" && (removing === member.userId
            ? <div className="workspace-remove-confirm">
              <span>Remove access and disconnect their agents?</span>
              <button className="quiet-button" disabled={busy} onClick={async () => {
                if (await remove("/api/workspaces/members", { userId: member.userId })) setRemoving(null);
              }}>Remove</button>
              <button className="quiet-button" disabled={busy} onClick={() => setRemoving(null)}>Cancel</button>
            </div>
            : <button className="workspace-text-button" aria-label={`Remove ${member.name}`} disabled={busy}
              onClick={() => setRemoving(member.userId)}>Remove</button>)}
        </div>)}
      </div>
      {owner && invitations.length > 0 && <div className="workspace-invitations">
        <h3>Waiting to join</h3>
        {invitations.map(invitation => <div className="workspace-pending" key={invitation.id}>
          <span>{invitation.email}</span>
          <small>Invited · seat reserved</small>
          <button className="workspace-text-button" disabled={busy} onClick={async () => {
            if (await remove("/api/workspaces/invitations", { id: invitation.id })) setCancelledInvite(invitation.id);
          }}>Cancel invitation</button>
        </div>)}
      </div>}
      {owner && <WorkspaceInviteForm cancelledId={cancelledInvite} workspaceId={workspace.id}
        reservedSeats={reservedSeats} busy={busy} setBusy={setBusy} />}
    </section>
    <section className="workspace-section">
      <span className="kicker">Free workspace</span>
      <h2>A small team, on us.</h2>
      <p>Up to three people, including the owner. Pending invitations reserve a place.</p>
      <Link className="quiet-button" href={`/recap?workspaceId=${encodeURIComponent(workspace.id)}&briefing=weekly#agent-recap`}>Use my agent to get this recap →</Link>
    </section>
  </div>;
}
