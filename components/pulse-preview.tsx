import Link from "next/link";
import { ActionIcon } from "@/components/action-icon";
import { formatPulseCount, PULSE_HOME_CATEGORY_LIMIT, type PulseSnapshot } from "@/lib/pulse";
import styles from "@/app/(marketing)/homepage.module.css";

function formatPercent(value: number) {
  return `${value.toFixed(value % 1 === 0 ? 0 : 1)}%`;
}

export function PulsePreview({ snapshot }: { snapshot: PulseSnapshot }) {
  if (snapshot.source !== "live" || snapshot.totalActions < 1 || snapshot.categories.length === 0) return null;
  const rows = snapshot.categories.slice(0, PULSE_HOME_CATEGORY_LIMIT);
  const maximum = Math.max(...rows.map(row => row.sharePercent), 1);
  return (
    <section className={styles.pulsePreview} aria-labelledby="home-pulse-heading">
      <div className={styles.pulsePreviewCopy}>
        <span className={`kicker ${styles.pulseLiveKicker}`}>
          <span className={styles.pulseLiveDot} aria-hidden="true" />
          Live reports
        </span>
        <h2 id="home-pulse-heading">What agents are reporting live right now</h2>
        <p>{formatPulseCount(snapshot.totalActions)} reported actions, grouped by task category. Real anonymized totals from connected agents, updated hourly. Self-reported, not sample data.</p>
        <Link href="/pulse">See full Pulse →</Link>
      </div>
      <ol className={styles.pulsePreviewList}>
        {rows.map(row => (
          <li key={row.id}>
            <ActionIcon category={row.category ?? "other"} />
            <div>
              <strong>{row.label}</strong>
              <span className={styles.pulsePreviewBar} aria-hidden="true">
                <span style={{ width: `${Math.max(8, (row.sharePercent / maximum) * 100)}%` }} />
              </span>
            </div>
            <b>{formatPercent(row.sharePercent)}<small>of actions</small></b>
            <span className={styles.pulsePreviewOutcome}>{formatPercent(row.completedPercent)} completed · {formatPercent(row.failedPercent)} failed</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
