"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export type AgentSchedule = {
  expectedEveryHours: number | null;
  expectedByHour: number | null;
  graceMinutes: number;
  watchTimeZone: string | null;
  silencedAt: string | null;
};

const ZONES = ["America/Los_Angeles", "America/New_York", "Europe/London", "Europe/Paris", "Asia/Hong_Kong", "Asia/Tokyo", "Australia/Sydney", "UTC"];

function scheduleMode(hours: number | null) {
  if (hours == null) return "off";
  if (hours === 24) return "daily";
  return "interval";
}

export function AgentScheduleForm({ agentId, workspaceId, initial, defaultTimeZone }: {
  agentId: string; workspaceId: string; initial: AgentSchedule; defaultTimeZone: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState(scheduleMode(initial.expectedEveryHours));
  const [everyHours, setEveryHours] = useState(initial.expectedEveryHours && initial.expectedEveryHours !== 24 ? initial.expectedEveryHours : 6);
  const [expectedByHour, setExpectedByHour] = useState<number | "">(initial.expectedByHour ?? "");
  const [graceMinutes, setGraceMinutes] = useState(initial.graceMinutes);
  const [watchTimeZone, setWatchTimeZone] = useState(initial.watchTimeZone ?? defaultTimeZone);
  const [paused, setPaused] = useState(Boolean(initial.silencedAt));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function save(nextPaused = paused) {
    setBusy(true);
    setMessage("");
    const expectedEveryHours = mode === "off" ? null : mode === "daily" ? 24 : everyHours;
    try {
      const response = await fetch(`/api/agents/${encodeURIComponent(agentId)}/schedule`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-monologue-workspace": workspaceId },
        body: JSON.stringify({
          expectedEveryHours,
          expectedByHour: mode === "daily" && expectedByHour !== "" ? Number(expectedByHour) : null,
          graceMinutes,
          watchTimeZone: mode === "off" ? null : watchTimeZone,
          paused: mode === "off" ? false : nextPaused,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not save this schedule.");
      setPaused(Boolean(body.schedule?.silencedAt));
      setMessage(mode === "off" ? "Watch is off." : nextPaused ? "Watch paused." : "Schedule saved.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save this schedule.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="agent-schedule" onSubmit={event => { event.preventDefault(); void save(); }}>
    <div>
      <span className="kicker">Expected schedule</span>
      <h2>This agent runs on a schedule</h2>
      <p>Monologue can only tell you when a watched agent hasn&apos;t reported. A missing report is not proof the agent didn&apos;t run.</p>
    </div>
    <label className="workspace-field">Schedule
      <select value={mode} onChange={event => setMode(event.target.value)}>
        <option value="off">Off</option>
        <option value="daily">Daily</option>
        <option value="interval">Every N hours</option>
      </select>
    </label>
    {mode === "interval" && <label className="workspace-field">Every
      <input type="number" min={1} max={720} value={everyHours} onChange={event => setEveryHours(Number(event.target.value))} />
      <small>hours</small>
    </label>}
    {mode === "daily" && <label className="workspace-field">Should report by
      <select value={expectedByHour} onChange={event => setExpectedByHour(event.target.value === "" ? "" : Number(event.target.value))}>
        <option value="">Any time that day</option>
        {Array.from({ length: 24 }, (_, hour) => <option key={hour} value={hour}>{new Intl.DateTimeFormat("en-US", { hour: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(2000, 0, 1, hour)))}</option>)}
      </select>
      <small>Local hour in the watch time zone.</small>
    </label>}
    {mode !== "off" && <>
      <label className="workspace-field">Grace minutes
        <input type="number" min={0} max={1440} value={graceMinutes} onChange={event => setGraceMinutes(Number(event.target.value))} />
      </label>
      <label className="workspace-field">Time zone
        <select value={watchTimeZone} onChange={event => setWatchTimeZone(event.target.value)}>
          {Array.from(new Set([watchTimeZone, defaultTimeZone, ...ZONES])).map(zone => <option key={zone}>{zone}</option>)}
        </select>
      </label>
    </>}
    <div className="agent-schedule-actions">
      <button className="primary-button" type="submit" disabled={busy}>{busy ? "Saving…" : "Save schedule"}</button>
      {mode !== "off" && <button className="secondary-button" type="button" disabled={busy} onClick={() => void save(!paused)}>{paused ? "Resume watch" : "Pause watch"}</button>}
    </div>
    {paused && mode !== "off" && <p className="workspace-feature-note">Watch is paused. This agent won&apos;t appear under Hasn&apos;t reported.</p>}
    {message && <p role="status">{message}</p>}
  </form>;
}
