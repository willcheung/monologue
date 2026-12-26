"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
type Settings = { emailEnabled: boolean; slackEnabled: boolean; slackChannel: string | null; hour: number; timeZone: string };
export function WorkspaceReportSettings({ initial, workspaceId, owner }: { initial: Settings; workspaceId: string; owner: boolean }) {
  const [settings, setSettings] = useState(initial); const [busy, setBusy] = useState(false); const [message, setMessage] = useState("");
  const router = useRouter();
  return <form className="workspace-report-settings" onSubmit={async event => {
    event.preventDefault(); setBusy(true); setMessage("");
    try { const response = await fetch("/api/workspaces/reports", { method: "POST", headers: { "Content-Type": "application/json", "x-monologue-workspace": workspaceId }, body: JSON.stringify(settings) }); const body = await response.json(); if (!response.ok) throw new Error(body.error); setMessage(settings.emailEnabled ? "Saved. The morning email will send at this hour when Resend is configured." : "Saved. Morning email is off."); router.refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not save settings."); } finally { setBusy(false); }
  }}>
    <div className="workspace-section-heading"><div><span className="kicker">Morning email</span><h2>Bring the brief to your inbox.</h2><p>New workspaces start with this on. Personal and shared workspaces can get one morning email with done work, open items, and watched agents that haven&apos;t reported. You can turn it off here.</p></div></div>
    <fieldset disabled={!owner || busy}>
      <label className="workspace-report-toggle"><input type="checkbox" checked={settings.emailEnabled} onChange={event => setSettings({ ...settings, emailEnabled: event.target.checked })} /><span><strong>Email the morning brief</strong><small>Sent to the workspace owner at the hour you choose.</small></span></label>
      <label className="workspace-report-toggle"><input type="checkbox" checked={settings.slackEnabled} onChange={event => setSettings({ ...settings, slackEnabled: event.target.checked })} /><span><strong>Slack report</strong><small>Slack delivery is not connected yet.</small></span></label>
      {settings.slackEnabled && <label className="workspace-field">Slack channel<input placeholder="#agent-updates" value={settings.slackChannel ?? ""} onChange={event => setSettings({ ...settings, slackChannel: event.target.value })} /><small>A channel name does not connect Slack.</small></label>}
      <div className="workspace-inline-form"><label className="workspace-field">Daily at<select value={settings.hour} onChange={event => setSettings({ ...settings, hour: Number(event.target.value) })}>{Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(2000,0,1,hour)))}</option>)}</select></label><label className="workspace-field">Timezone<select value={settings.timeZone} onChange={event => setSettings({ ...settings, timeZone: event.target.value })}>{Array.from(new Set([settings.timeZone, "America/Los_Angeles", "America/New_York", "Europe/London", "Europe/Paris", "Asia/Hong_Kong", "Asia/Tokyo", "Australia/Sydney", "UTC"])).map(zone => <option key={zone}>{zone}</option>)}</select></label></div>
      <p className="workspace-feature-note">When email is on, Monologue sends this brief through Resend at the chosen local hour. Quiet mornings with no overnight reports, no open items, and no overdue watched agents are skipped. A morning with only overdue watched agents still sends.</p>
      {owner && <button className="primary-button" type="submit">{busy ? "Saving…" : "Save report settings"}</button>}
    </fieldset>{!owner && <p>Ask your workspace owner to manage delivery settings.</p>}{message && <p role="status">{message}</p>}
  </form>;
}
