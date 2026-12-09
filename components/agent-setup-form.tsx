"use client";

import { useState } from "react";
import { AgentSetupChooser } from "@/components/agent-setup-chooser";
import { API_KEY_ADVANCED_LABEL, API_KEY_WHEN } from "@/lib/setup-prompt";

export function AgentSetupForm({ workspaceId, setupPrompt, instanceUrl = "https://www.monologue.events", mcpUrl }: { workspaceId?: string; setupPrompt?: string; instanceUrl?: string; mcpUrl?: string }) {
  const [name, setName] = useState("My first agent");
  const [newKey, setNewKey] = useState<string | null>(null);
  const [keyRevealed, setKeyRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const requestHeaders = { "Content-Type": "application/json", ...(workspaceId && { "x-monologue-workspace": workspaceId }) };

  async function createKey(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(null); setNewKey(null); setKeyRevealed(false); setCopied(false);
    try {
      const response = await fetch("/api/keys", {
        method: "POST", headers: requestHeaders, body: JSON.stringify({ name }),
      });
      const body = await response.json();
      if (!response.ok) { setError(body.error ?? "Could not create the key"); return; }
      setNewKey(body.key.key);
    } catch {
      setError("Could not confirm the connection. Check My agents before trying again.");
    } finally { setBusy(false); }
  }

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { setError("Could not copy the key. Use Reveal and copy it into your agent's secure credentials screen."); }
  }

  return <div className="key-manager">
    <AgentSetupChooser instanceUrl={instanceUrl} mcpUrl={mcpUrl} basePrompt={setupPrompt} />
    <details className="api-key-fallback">
    <summary>{API_KEY_ADVANCED_LABEL}</summary>
    <p>{API_KEY_WHEN} Save the key in its secure credentials screen, never in chat.</p>
    <form className="key-form" onSubmit={createKey}>
      <label>Agent name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required /></label>
      <button type="submit" disabled={busy}>{busy ? "Working…" : "Create API key"}</button>
    </form>
    {newKey && <div className="new-key">
      <strong>Your new key</strong>
      <p>Save this as <code>MONOLOGUE_API_KEY</code> through your agent&apos;s secure Connect or secrets screen. Your agent will keep using it, so you should not need to enter it again. Never paste it into regular chat. Monologue Agent Feed will not show it again.</p>
      <code className="secret-value">{keyRevealed ? newKey : `${newKey.slice(0, 9)}${"•".repeat(24)}`}</code>
      <div className="secret-actions">
        <button type="button" onClick={() => copy(newKey)}>{copied ? "Copied key" : "Copy key"}</button>
        <button className="quiet-button" type="button" onClick={() => setKeyRevealed((value) => !value)}>{keyRevealed ? "Hide" : "Reveal"}</button>
        <button className="quiet-button" type="button" onClick={() => setNewKey(null)}>I&apos;ve saved it</button>
      </div>
    </div>}
    </details>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
