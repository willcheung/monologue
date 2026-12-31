import type { Metadata } from "next";
import Link from "next/link";
import { ActionDetail } from "@/components/action-detail";
import { FeedReadback } from "@/components/feed-readback";
import { FeedTimeline } from "@/components/feed-timeline";
import { Header } from "@/components/header";
import { MorningBrief } from "@/components/morning-brief";
import { TimelineTarget } from "@/components/timeline-target";
import { DEMO_FEED_ACTIONS, demoAction, demoMorningBrief } from "@/lib/demo-feed";
import { demoFeedReadback } from "@/lib/demo-readback";
import { isCloudMode } from "@/lib/runtime";

// Public sample feed. Do not import the database, auth, or workspace resolvers here.
const description = "Look through a sample Monologue Agent Feed: a coding agent, a scheduler bot, and an email assistant, with completed, pending, and failed actions from one day.";

export const metadata: Metadata = {
  title: "Demo feed — Monologue Agent Feed",
  description,
  alternates: { canonical: "/demo" },
  robots: { index: true, follow: true },
  openGraph: { title: "Demo feed — Monologue Agent Feed", description, url: "/demo" },
  twitter: { card: "summary_large_image", title: "Demo feed — Monologue Agent Feed", description },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function single(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function DemoPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const actionId = single(params.action);
  const detail = actionId ? demoAction(actionId) : undefined;
  const brief = demoMorningBrief();
  const agent = brief.done.find(group => group.agentName === single(params.agent))?.agentName;
  const queryString = agent ? new URLSearchParams({ agent }).toString() : "";
  const actions = agent ? DEMO_FEED_ACTIONS.filter(action => action.agentName === agent && action.status === "completed")
    : [...DEMO_FEED_ACTIONS];
  const cloud = isCloudMode();
  const startHref = cloud ? "/sign-in" : "/feed";
  const startLabel = cloud ? "Sign up" : "Open your feed";
  const readback = demoFeedReadback(DEMO_FEED_ACTIONS);

  return <>
    <Header />
    <main className="page-shell">
      <aside className="demo-banner" aria-label="Sample data">
        <p>This is sample data. No real workspace is shown.</p>
        <Link className="primary-button" href={startHref}>{startLabel}</Link>
      </aside>
      <section className="intro">
        <span className="kicker">What changed?</span>
        <h1>The things your <span className="intro-ending">agents <em>did.</em></span></h1>
        <p>A running record of what they changed on your behalf.</p>
      </section>
      <MorningBrief brief={brief} workspaceId="sample" queryString={queryString} demoMode basePath="/demo" />
      <TimelineTarget queryString={queryString}>
        <div className="feed-summary">
          <span role="status">{agent ? `${agent} · ${actions.length} completed` : `${actions.length} actions`}</span>
          {agent ? <Link href="/demo#timeline" scroll={false}>Clear filter</Link> : <span>Sample feed</span>}
        </div>
        <FeedTimeline actions={actions} queryString={queryString} basePath="/demo" />
      </TimelineTarget>
      {!agent && <FeedReadback id="demo-readback" lead={readback.lead} question={readback.question} answer={readback.answer} note="Answered from the reports above." />}
    </main>
    {detail && <ActionDetail action={detail} closeHref={agent ? `/demo?${queryString}` : "/demo"} />}
  </>;
}
