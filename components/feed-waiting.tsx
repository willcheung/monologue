import Link from "next/link";
import { actionReportCurl, mcpFirstReportPrompt } from "@/lib/action-report-example";
import { connectedNamesSentence } from "@/lib/reporting-connections";
import { CopySetupButton } from "./copy-setup-button";
import { FeedArrival } from "./feed-arrival";

export function FeedWaiting({ names, apiKeyOnly, origin, workspaceId }: {
  names: string[];
  apiKeyOnly: boolean;
  origin: string;
  workspaceId: string;
}) {
  const prompt = mcpFirstReportPrompt();
  const curl = actionReportCurl(origin);
  const target = names.length === 1 ? names[0] : "a connected agent";
  return <div className="empty feed-waiting">
    <h2>Waiting for the first report</h2>
    <p>{connectedNamesSentence(names)}</p>
    <p>Paste this into {target}. It asks for one <code>report_action</code> call, using the same example from the developer docs.{apiKeyOnly && <> This connection uses an API key. <Link href="/developers">Connect over MCP</Link> to send the prompt above.</>}</p>
    <pre role="group" aria-label="Prompt for your agent"><code>{prompt}</code></pre>
    <CopySetupButton prompt={prompt} label="Copy prompt" />
    {apiKeyOnly && <details className="feed-waiting-key">
      <summary>Using an API key instead?</summary>
      <p>Send this test call to <code>POST /api/actions</code>. It is the same example from the developer docs. Run it where <code>MONOLOGUE_API_KEY</code> is already saved, and keep that key out of chat.</p>
      <pre role="group" aria-label="Test call"><code>{curl}</code></pre>
      <CopySetupButton prompt={curl} label="Copy test call" />
    </details>}
    <p>The feed updates when that first report arrives.</p>
    <FeedArrival workspaceId={workspaceId} />
  </div>;
}
