import { actionReportCurl, mcpFirstReportPrompt } from "@/lib/action-report-example";
import { connectedNamesSentence, type ReportingConnection } from "@/lib/reporting-connections";
import { CopySetupButton } from "./copy-setup-button";
import { FeedArrival } from "./feed-arrival";

export function FeedWaiting({ names, trigger, origin, workspaceId }: {
  names: string[];
  trigger: ReportingConnection["kind"];
  origin: string;
  workspaceId: string;
}) {
  const curl = actionReportCurl(origin);
  const prompt = mcpFirstReportPrompt();
  const target = names.length === 1 ? names[0] : "a connected agent";
  return <div className="empty feed-waiting">
    <h2>Waiting for the first report</h2>
    <p>{connectedNamesSentence(names)}</p>
    {trigger === "rest" ? <>
      <p>Send this test call to <code>POST /api/actions</code>. It is the same example from the developer docs. Run it where <code>MONOLOGUE_API_KEY</code> is already saved, and keep that key out of chat.</p>
      <pre aria-label="Test call"><code>{curl}</code></pre>
      <CopySetupButton prompt={curl} label="Copy test call" />
    </> : <>
      <p>Paste this into {target}. It asks for one <code>report_action</code> call, using the same example from the developer docs.</p>
      <pre aria-label="Prompt for your agent"><code>{prompt}</code></pre>
      <CopySetupButton prompt={prompt} label="Copy prompt" />
    </>}
    <p>The feed updates when that first report arrives.</p>
    <FeedArrival workspaceId={workspaceId} />
  </div>;
}
