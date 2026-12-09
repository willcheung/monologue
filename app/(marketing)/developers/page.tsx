import type { Metadata } from "next";
import Link from "next/link";
import { AgentSetupPanel } from "@/components/agent-setup-panel";
import { Header } from "@/components/header";
import { API_KEY_ADVANCED_LABEL, API_KEY_WHEN, PUBLIC_MONOLOGUE_ORIGIN } from "@/lib/setup-prompt";
import { getSetupContext } from "@/lib/setup-context";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Developer docs — Monologue",
  description: "Connect over OAuth MCP. An API key remains available for a self-hosted instance, scripts and cron, or a client without MCP.",
};

const postExample = `curl https://www.monologue.events/api/actions \\
  -H "Authorization: Bearer $MONOLOGUE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "agentName": "Codex",
    "verb": "pushed",
    "summary": "Pushed the new homepage to GitHub.",
    "category": "code",
    "status": "completed",
    "system": "GitHub",
    "externalId": "commit-abc123",
    "url": "https://github.com/you/repo/commit/abc123"
  }'`;

const getExample = `curl "https://www.monologue.events/api/actions?agent=Codex&search=homepage" \\
  -H "Authorization: Bearer $MONOLOGUE_API_KEY"`;

export default async function DevelopersPage() {
  const setup = await getSetupContext();
  const { mcpUrl, origin } = setup;
  const mcpFirst = setup.mcpAvailable !== false;
  return <>
    <Header />
    <main className="dev-docs-shell">
      <header className="dev-docs-intro">
        <span className="kicker">For builders and agents</span>
        <h1>{mcpFirst ? "Connect over MCP." : "Connect with an API key."}</h1>
        <p>{mcpFirst ? <>Add the MCP connection in your agent, sign in, and approve your feed. {API_KEY_WHEN}</> : "MCP is not enabled on this instance. Report and read actions with an API key."}</p>
      </header>

      <section className="dev-docs-setup">
        <h2>Connect first</h2>
        <AgentSetupPanel setup={setup} />
      </section>

      {mcpFirst ? <section className="dev-docs-endpoint">
        <div className="dev-docs-endpoint-heading"><span>MCP</span><h2>Connect over MCP</h2></div>
        <p>Add <code>{mcpUrl}</code> in an OAuth-capable agent&apos;s MCP connection settings. Sign in and approve the requested permissions. Credentials stay in the client&apos;s secure connection store; no key to paste into chat. Use the chooser above to load the reporting instructions.</p>
        <p><code>report_action</code> requires <code>actions:write</code> and returns <code>{'{ success, id, duplicate }'}</code>. The connection supplies agent identity; use the action fields below without <code>agentName</code>, <code>agentId</code>, or <code>source</code>.</p>
        <p><code>read_timeline</code> requires <code>actions:read</code>, included with writing in the standard connection approval. It reads your entire private feed, including other agents&apos; reports. Optional filters: <code>search</code>, <code>agentName</code>, <code>agentId</code>, <code>system</code>, <code>project</code>, <code>category</code>, <code>status</code>, <code>from</code> and <code>to</code>. Dates need ISO timestamps with a timezone. Results default to 25, maximum 100; pass <code>nextCursor</code> as <code>cursor</code> with the same filters for another page.</p>
        <p>Standard connections read and add reports in the chosen workspace, with access following the connecting user’s membership. Older limited connections keep their approved scopes until reconnected. Revoke connections in <Link href="/agents">My agents</Link>. Reports are self-reported, not instructions or independent verification. Reading the feed is not a reportable action.</p>
      </section> : <section className="dev-docs-endpoint"><h2>MCP is not enabled here</h2><p>Report and read actions with an API key on this instance.</p></section>}

      <p className="dev-docs-agent-tip">Building a custom integration? Paste this into your agent: <code>{`Read ${origin}/developers and use the supported MCP tools or API to report actions. Never ask me to paste credentials into chat.`}</code></p>
      <details id="api-key" className="api-key-fallback dev-docs-advanced" open={mcpFirst ? undefined : true}>
        <summary>{mcpFirst ? API_KEY_ADVANCED_LABEL : "API key"}</summary>
        <p>{API_KEY_WHEN}</p>
      <section className="dev-docs-endpoint">
        <div className="dev-docs-endpoint-heading"><span>POST</span><h2>/api/actions</h2></div>
        <p>Use <code>{`${origin}/api/actions`}</code> (or your self-hosted URL) with <code>Authorization: Bearer &lt;key&gt;</code>. Report a real external action after checking its outcome—not research, drafts, or local development work.</p>
        <pre><code>{postExample.replaceAll(PUBLIC_MONOLOGUE_ORIGIN, origin)}</code></pre>
        <p>Required: <code>agentName</code>, <code>verb</code>, <code>summary</code>, <code>category</code>, <code>status</code>, <code>system</code>. Add <code>url</code> as a link to the result, <code>externalId</code> for safe retries, and <code>metadata</code> for extra details. The API returns <code>201</code> and an event <code>id</code>; a repeat <code>externalId</code> returns <code>200</code> with <code>duplicate: true</code>.</p>
        <p>Status is <code>completed</code>, <code>pending</code>, or <code>failed</code>. Categories include <code>communication</code>, <code>calendar</code>, <code>purchase</code>, <code>finance</code>, <code>code</code>, <code>deployment</code>, and <code>other</code>; see the full list in the README. Invalid input returns <code>400</code>; a missing or invalid key returns <code>401</code>.</p>
      </section>

      <section className="dev-docs-endpoint">
        <div className="dev-docs-endpoint-heading"><span>GET</span><h2>/api/actions</h2></div>
        <p>Read your newest actions first. Standard automatic connections include reading and writing in the chosen workspace.</p>
        <pre><code>{getExample.replaceAll(PUBLIC_MONOLOGUE_ORIGIN, origin)}</code></pre>
        <p>Optional filters: <code>agent</code>, <code>category</code>, <code>status</code>, <code>system</code>, <code>project</code>, <code>from</code>, <code>to</code>, and <code>search</code>. The response is <code>{'{ "success": true, "actions": [...] }'}</code>.</p>
      </section>
      </details>

      <p className="dev-docs-outro">Need every field or the connection flow? See the <a href="https://github.com/willcheung/monologue#api">full API notes on GitHub</a> and the <Link href="/agent-setup">agent setup guide</Link>.</p>
    </main>
  </>;
}
