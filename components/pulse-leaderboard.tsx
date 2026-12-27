import Image from "next/image";
import { ActionIcon } from "@/components/action-icon";
import type { PulseRow } from "@/lib/pulse";
import styles from "@/app/(marketing)/pulse/pulse.module.css";

function formatPercent(value: number) {
  return `${value.toFixed(value % 1 === 0 ? 0 : 1)}%`;
}

function PulseMark({ row }: { row: PulseRow }) {
  if (row.category) return <ActionIcon category={row.category} />;
  if (row.logo) {
    return <span className={styles.logoMark}><Image src={row.logo} alt="" width={28} height={28} unoptimized /></span>;
  }
  return <span className={styles.letterMark} aria-hidden="true">{row.label.slice(0, 1)}</span>;
}

export function PulseLeaderboard({
  labelledBy,
  rows,
  shareLabel,
  outcomeLabel,
}: {
  labelledBy: string;
  rows: PulseRow[];
  shareLabel: string;
  outcomeLabel: string;
}) {
  const maximum = Math.max(...rows.map(row => row.sharePercent), 1);
  return (
    <ol className={styles.board} aria-labelledby={labelledBy}>
      <li className={styles.boardHead} aria-hidden="true">
        <span />
        <span />
        <span>Ranked</span>
        <span className={styles.headMetrics}><span>{shareLabel}</span><span>{outcomeLabel}</span></span>
      </li>
      {rows.map(row => (
        <li className={styles.row} key={row.id}>
          <span className={styles.rank}>{row.rank}</span>
          <PulseMark row={row} />
          <div className={styles.copy}>
            <strong>{row.label}</strong>
            <span>{row.description}</span>
            <span className={styles.barTrack} aria-hidden="true">
              <span className={styles.barFill} style={{ width: `${Math.max(6, (row.sharePercent / maximum) * 100)}%` }} />
            </span>
          </div>
          <div className={styles.metrics}>
            <span className={styles.sharePill}>{formatPercent(row.sharePercent)}<small>share</small></span>
            <span className={styles.donePill}>{formatPercent(row.completedPercent)}<small>completed</small></span>
            {row.failedPercent > 0 ? <span className={styles.failPill}>{formatPercent(row.failedPercent)} failed</span> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
