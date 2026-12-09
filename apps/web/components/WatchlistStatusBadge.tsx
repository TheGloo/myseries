import { WATCH_STATUS_LABELS, type WatchStatus } from "@/lib/watchlists";

import styles from "./WatchlistStatusBadge.module.css";

const VARIANTS: Record<WatchStatus, string | undefined> = {
  PLANNED: styles.planned,
  WATCHING: styles.watching,
  WATCHED: styles.watched,
};

/** Farbiges Badge für den Watchlist-Status; das Label steht immer als Text (Farbe nie allein). */
export function WatchlistStatusBadge({ status }: { status: WatchStatus }) {
  const variant = VARIANTS[status];
  return (
    <span className={variant ? `${styles.badge} ${variant}` : styles.badge} data-status={status}>
      {WATCH_STATUS_LABELS[status] ?? status}
    </span>
  );
}
