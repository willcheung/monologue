import type { Metadata } from "next";
import Link from "next/link";
import { ActionDetail } from "@/components/action-detail";
import { FeedReadback } from "@/components/feed-readback";
import { FeedTimeline } from "@/components/feed-timeline";
import { Header } from "@/components/header";
import { MorningBrief } from "@/components/morning-brief";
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
  const actionId = single((await searchParams).action);
  const detail = actionId ? demoAction(actionId) : undefined;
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
      <div className="feed-summary">
        <span role="status">{`${DEMO_FEED_ACTIONS.length} actions`}</span>
        <span>Sample feed</span>
      </div>
      <MorningBrief brief={demoMorningBrief()} workspaceId="sample" queryString="" demoMode basePath="/demo" />
      <FeedTimeline actions={[...DEMO_FEED_ACTIONS]} queryString="" basePath="/demo" />
      <FeedReadback id="demo-readback" lead={readback.lead} question={readback.question} answer={readback.answer} note="Answered from the reports above." />
    </main>
    {detail && <ActionDetail action={detail} closeHref="/demo" />}
  </>;
}
