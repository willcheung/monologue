"use client";

import { useId, useState } from "react";
import type { Briefing } from "@/lib/feed-briefing";
import { CopySetupButton } from "./copy-setup-button";

export function AgentBriefing({ briefings, scopeLabel, error, defaultOpen = false }: {
  briefings: Briefing[]; scopeLabel: string; error: string | null; defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [selected, setSelected] = useState("weekly");
  const panelId = useId();
  const descriptionId = useId();
  const briefing = briefings.find(item => item.id === selected) ?? briefings[0];
  return <section id="agent-recap" className="agent-briefing" aria-label="Agent recap">
    <div className="agent-briefing-intro">
      <button className="quiet-button" type="button" aria-expanded={open} aria-controls={panelId} aria-describedby={descriptionId} onClick={() => setOpen(current => !current)}>
        {open ? "Close agent recap" : "Use my agent to get this recap"}<span aria-hidden="true">{open ? " −" : " →"}</span>
      </button>
      <p id={descriptionId}>Ask your AI agent what changed and what needs your attention.</p>
    </div>
    <div className="agent-briefing-panel" id={panelId} hidden={!open}>
      {open && <>
        <div className="briefing-choices" role="group" aria-label="Briefing type">{briefings.map(item => <button type="button" key={item.id} aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}>{item.label}</button>)}</div>
        <p className="briefing-scope">{scopeLabel}</p>
        <p className="briefing-request">{briefing.request}</p>
        {error ? <p className="form-error" role="alert">{error}</p> : <>
          <CopySetupButton key={briefing.prompt} prompt={briefing.prompt} label="Copy briefing prompt" />
          <p className="briefing-help">Paste it into your agent. Setup is included. Connect once to read and report in this workspace.</p>
        </>}
      </>}
    </div>
  </section>;
}
