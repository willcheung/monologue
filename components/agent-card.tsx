import type { AgentFeedAccess } from "@/lib/billing-access";
import { AgentName } from "./agent-name";
import { ArrowUpRight } from "lucide-react";
import { AgentAvatar } from "./agent-avatar";
import type { ReactNode } from "react";

function relativeTime(value: Date | null) {
  if (!value) return "No actions yet";
  const seconds = Math.max(0, Math.floor((Date.now() - value.getTime()) / 1000));
  if (seconds < 60) return "Active just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Active ${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Active ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `Active ${days}d ago`;
}

export type AgentCardData = {
  id: string;
  workspaceId: string;
  name: string;
  platform: string | null;
  isGrokBotSubAgent: boolean;
  connectedByName?: string | null;
  description: string | null;
  feedAccess?: AgentFeedAccess;
  actionCount: number;
  lastActive: Date | null;
  systems: string[];
  mostLikely: string;
  connectedToMonologue: boolean;
  expectedEveryHours?: number | null;
  silencedAt?: Date | null;
};

export function AgentCard({ agent, editable, children }: { agent: AgentCardData; editable: boolean; children?: ReactNode }) {
  const platformLabel = agent.isGrokBotSubAgent ? "Grok Bot sub-agent" : agent.platform ?? "AI agent";
  const locked = agent.feedAccess === "locked";
  const badge = { included: "Included", paid: "Paid access", locked: "Feed locked", waiting: "Waiting for reports" };
  return <article className="agent-card">
    <div className="agent-card-heading">
      <AgentAvatar name={agent.name} />
      <div><span>{platformLabel}</span><AgentName id={agent.id} name={agent.name} workspaceId={agent.workspaceId} editable={editable} link={!locked} />{agent.connectedByName && <small className="action-person">{agent.connectedByName}</small>}</div>
      {agent.feedAccess ? <span className={`agent-feed-access${locked ? " agent-feed-locked" : ""}`}>{badge[agent.feedAccess]}</span> : <ArrowUpRight size={18} />}
    </div>
    {locked ? <p>Reporting stays on.</p> : <>
    <p>{agent.description ?? "An agent with a track record in your Monologue Agent Feed."} <em>{agent.mostLikely}</em></p>
    <div className="agent-card-systems">
      <span>Has worked with</span>
      <div>{agent.systems.slice(0, 3).map((system) => <b key={system}>{system}</b>)}{agent.systems.length > 3 && <b>+{agent.systems.length - 3}</b>}</div>
    </div>
    <div className="agent-card-footer">
      <strong>{agent.actionCount} {agent.actionCount === 1 ? "action" : "actions"}</strong>
      <span>{relativeTime(agent.lastActive)}</span>
    </div>
    </>}
    {agent.isGrokBotSubAgent && <small className="agent-shared-connection">Reports through a shared connection.</small>}
    {agent.expectedEveryHours != null && <small className="agent-watch-status">{agent.silencedAt ? "Watch paused" : agent.expectedEveryHours === 24 ? "Watched daily" : `Watched every ${agent.expectedEveryHours}h`}</small>}
    {children}
  </article>;
}
