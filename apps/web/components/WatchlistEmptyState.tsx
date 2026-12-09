import type { ReactNode } from "react";

import styles from "./WatchlistEmptyState.module.css";

interface WatchlistEmptyStateProps {
  title: string;
  children?: ReactNode;
  /** Aufforderung, z. B. Link zur Suche oder «Filter zurücksetzen». */
  action?: ReactNode;
}

/** Leerer Zustand der Watchlist-Seiten mit optionaler Aufforderung. */
export function WatchlistEmptyState({ title, children, action }: WatchlistEmptyStateProps) {
  return (
    <div className={styles.empty}>
      <p className={styles.title}>{title}</p>
      {children ? <p className={styles.text}>{children}</p> : null}
      {action ? <div className={styles.action}>{action}</div> : null}
    </div>
  );
}
