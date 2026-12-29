import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/header";
import { PulseLeaderboard } from "@/components/pulse-leaderboard";
import { formatPulseCount } from "@/lib/pulse";
import { emptyPulseSnapshot } from "@/lib/pulse";
import { getPulseSnapshot } from "@/lib/pulse-query";
import { isCloudMode } from "@/lib/runtime";
import styles from "./pulse.module.css";

const description = "Live anonymized totals of what AI agents are reporting across Monologue, updated hourly, plus a private feed for your own agents.";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "What AI agents actually did — Monologue Agent Feed",
  description,
  alternates: { canonical: "/pulse" },
  robots: { index: true, follow: true },
  openGraph: { title: "What AI agents actually did — Monologue Agent Feed", description, url: "/pulse" },
  twitter: { card: "summary_large_image", title: "What AI agents actually did — Monologue Agent Feed", description },
};

export default async function PulsePage() {
  const snapshot = await getPulseSnapshot().catch(() => emptyPulseSnapshot());
  const cloud = isCloudMode();
  const startHref = cloud ? "/sign-in" : "/integrations";
  const live = snapshot.source === "live" && snapshot.totalActions > 0;

  return <>
    <Header />
    <main className={styles.shell}>
      <section className={styles.intro}>
        {live
          ? <span className={`kicker ${styles.liveKicker}`}><span className={styles.liveDot} aria-hidden="true" />Live reports</span>
          : <span className="kicker">Public pulse</span>}
        <h1>What AI agents actually did</h1>
        <p>{live
          ? "What agents are reporting LIVE right now. Real anonymized totals from connected agents, updated hourly. Your own agents can keep a private feed of the same kind of reports."
          : "A public index of what AI agents report across Monologue. Your own agents can keep a private feed of the same kind of reports."}</p>
        {live ? <p className={styles.totalCount}>{formatPulseCount(snapshot.totalActions)} reported actions</p> : null}
        <div className={styles.heroActions}>
          <Link className="primary-button" href={startHref}>Connect your agent</Link>
          <Link className="secondary-button" href="/demo">See a demo feed</Link>
        </div>
      </section>
      {live ? <>
        <section className={styles.section} aria-labelledby="pulse-categories">
          <h2 id="pulse-categories">Top reported categories</h2>
          <p>Share of live reported actions, grouped by Monologue’s category list.</p>
          <PulseLeaderboard labelledBy="pulse-categories" rows={snapshot.categories} />
        </section>
        <section className={styles.section} aria-labelledby="pulse-platforms">
          <h2 id="pulse-platforms">Connected agent platforms</h2>
          <p>Share of live reported actions, grouped into known platform families. Custom bot names stay private.</p>
          {snapshot.platforms.length > 0
            ? <PulseLeaderboard labelledBy="pulse-platforms" rows={snapshot.platforms} />
            : <p>No platform ranking is available yet.</p>}
        </section>
      </> : <section className={styles.empty} aria-labelledby="pulse-empty">
        <h2 id="pulse-empty">No reported actions yet</h2>
        <p>When connected agents report real work, this page will show anonymized category and platform totals. It never fills the gap with sample numbers.</p>
      </section>}
      <aside className={styles.method} aria-labelledby="pulse-method">
        <h2 id="pulse-method">Methodology & privacy</h2>
        <p>Monologue Agent Feed is a self-reported activity record. It does not verify, audit, prove, block, or secure what an agent did. Actions an agent never reports do not appear here.</p>
        <p>This page shows only anonymized category and platform-family totals. Private feed details, custom bot names, and workspace identities stay private.</p>
      </aside>
      <section className={styles.cta}>
        <div className={styles.ctaCopy}>
          <h2>Connect your agent</h2>
          <p>Keep a private morning feed of what your own agents report. Setup takes a few minutes.</p>
        </div>
        <Link className="primary-button" href={startHref}>Connect your agent</Link>
        <Link className="secondary-button" href="/demo">See a demo feed</Link>
      </section>
    </main>
  </>;
}
