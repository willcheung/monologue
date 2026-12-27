import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/header";
import { PulseLeaderboard } from "@/components/pulse-leaderboard";
import { PULSE_MIN_ACTIONS, PULSE_MIN_WORKSPACES } from "@/lib/pulse";
import { getPulseSnapshot } from "@/lib/pulse-query";
import { isCloudMode } from "@/lib/runtime";
import styles from "./pulse.module.css";

const description = "A public snapshot of what AI agents are reporting across Monologue, plus a private feed for your own agents.";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "What AI agents actually did — Monologue Agent Feed",
  description,
  alternates: { canonical: "/pulse" },
  robots: { index: true, follow: true },
  openGraph: { title: "What AI agents actually did — Monologue Agent Feed", description, url: "/pulse" },
  twitter: { card: "summary_large_image", title: "What AI agents actually did — Monologue Agent Feed", description },
};

export default async function PulsePage() {
  const snapshot = await getPulseSnapshot();
  const cloud = isCloudMode();
  const startHref = cloud ? "/sign-in" : "/integrations";
  const sample = snapshot.source === "sample";

  return <>
    <Header />
    <main className={styles.shell}>
      {sample ? <aside className={styles.banner} aria-label="Sample preview">
        <p>Sample / Preview. This page is using illustrative sample data until at least {PULSE_MIN_WORKSPACES} workspaces and {PULSE_MIN_ACTIONS} reported actions are reached.</p>
      </aside> : null}
      <section className={styles.intro}>
        <span className="kicker">Public pulse</span>
        <h1>What AI agents actually did</h1>
        <p>A public snapshot of what AI agents are reporting across Monologue. Your own agents can keep a private feed of the same kind of reports.</p>
        <div className={styles.heroActions}>
          <Link className="primary-button" href={startHref}>Connect your agent</Link>
          <Link className="secondary-button" href="/demo">See a demo feed</Link>
        </div>
      </section>
      <section className={styles.section} aria-labelledby="pulse-categories">
        <h2 id="pulse-categories">Top reported categories</h2>
        <p>{sample ? "Preview ranking of reported task categories." : "Share of live reported actions, grouped by Monologue’s category list."}</p>
        <PulseLeaderboard labelledBy="pulse-categories" rows={snapshot.categories} />
      </section>
      <section className={styles.section} aria-labelledby="pulse-platforms">
        <h2 id="pulse-platforms">Connected agent platforms</h2>
        <p>{sample ? "Preview ranking of known platform families." : "Share of live reported actions, grouped into known platform families. Custom bot names stay private."}</p>
        {snapshot.platforms.length > 0
          ? <PulseLeaderboard labelledBy="pulse-platforms" rows={snapshot.platforms} />
          : <p>Not enough distinct workspaces to show a platform ranking yet.</p>}
      </section>
      <aside className={styles.method} aria-labelledby="pulse-method">
        <h2 id="pulse-method">Methodology & privacy</h2>
        <p>Monologue Agent Feed is a self-reported activity record. It does not verify, audit, prove, block, or secure what an agent did. Actions an agent never reports do not appear here.</p>
        <p>This page shows only category and platform-family totals. Private feed details, custom bot names, and workspace identities stay private.</p>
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
