"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ACTION_READ_SCOPE, ACTION_WRITE_SCOPE } from "@/lib/agent-scopes";
import { useBrowserTime } from "@/lib/use-browser-time";

export type AgentConnectionRecord = {
  id: string;
  name: string;
  prefix: string;
  scopes: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
};

const dateOptions: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
};
const utcDateFormat = new Intl.DateTimeFormat("en-US", { ...dateOptions, timeZone: "UTC" });

function browserDateFormat() {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", dateOptions);
    return formatter.resolvedOptions().timeZone ? formatter : utcDateFormat;
  } catch {
    return utcDateFormat;
  }
}

function connectionPermissions(scopes: string) {
  const grantedScopes = scopes.split(/\s+/);
  const canRead = grantedScopes.includes(ACTION_READ_SCOPE);
  const canWrite = grantedScopes.includes(ACTION_WRITE_SCOPE);
  if (canRead && canWrite) return "Read and add actions";
  if (canRead) return "Read timeline only";
  if (canWrite) return "Add actions only";
  return "No action permissions";
}

export function AgentConnections({ connections, workspaceId, unlinked = false }: {
  connections: AgentConnectionRecord[];
  workspaceId: string;
  unlinked?: boolean;
}) {
  const router = useRouter();
  const dateFormat = useBrowserTime() ? browserDateFormat() : utcDateFormat;
  const summary = useRef<HTMLElement>(null);
  const [revoking, setRevoking] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function revoke(id: string, button: HTMLButtonElement) {
    const wasFocused = document.activeElement === button;
    setRevoking(true);
    setError(null);
    try {
      const response = await fetch("/api/keys", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "x-monologue-workspace": workspaceId },
        body: JSON.stringify({ id }),
      });
      if (!response.ok) throw new Error("Revocation failed");
      if (wasFocused && (document.activeElement === button || document.activeElement === document.body)) {
        summary.current?.focus();
      }
      startTransition(() => router.refresh());
    } catch {
      setError("Could not confirm revocation. Reload this page to check the connection’s status.");
    } finally {
      setRevoking(false);
    }
  }

  return <details className="agent-connections">
    <summary ref={summary}>{unlinked ? "Other connections" : "Connections"} ({connections.length})</summary>
    {unlinked && <p>These connections aren’t linked to an agent.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <ul className="key-list">
      {connections.map((connection) => {
        const label = connection.prefix === "OAuth connection" ? "MCP connection" : `API key · ${connection.prefix}••••`;
        return <li className="key-row" key={connection.id}>
          <div>
            <strong>{unlinked ? connection.name : label}</strong>
            {unlinked && <span>{label}</span>}
            <span>{connectionPermissions(connection.scopes)}{connection.revokedAt && " · Revoked"}</span>
            <span>{connection.lastUsedAt ? <>Last used <time dateTime={connection.lastUsedAt.toISOString()}>{dateFormat.format(connection.lastUsedAt)}</time></> : "Never used"}</span>
            <span>Added <time dateTime={connection.createdAt.toISOString()}>{dateFormat.format(connection.createdAt)}</time></span>
          </div>
          {!connection.revokedAt && <button type="button" disabled={revoking || refreshing} onClick={(event) => void revoke(connection.id, event.currentTarget)}>Revoke</button>}
        </li>;
      })}
    </ul>
  </details>;
}
