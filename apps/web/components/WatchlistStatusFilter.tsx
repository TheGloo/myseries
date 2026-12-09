import Link from "next/link";

import { STATUS_FILTERS, type StatusFilter } from "@/lib/watchlists";

import styles from "./WatchlistStatusFilter.module.css";

interface WatchlistStatusFilterProps {
  /** Aktiver Filter (aus `?status=`). */
  active: StatusFilter;
  /** URL je Filter, z. B. `watchlistHref(id, filter)`. */
  hrefFor: (filter: StatusFilter) => string;
  /** Optionale Anzahl Einträge je Filter (nur wenn alle Einträge clientseitig bekannt sind). */
  counts?: Partial<Record<StatusFilter, number>>;
}

/** Statusfilter als Chips («Alle» plus je Status); Links über `?status=`, aktiver mit aria-current. */
export function WatchlistStatusFilter({ active, hrefFor, counts }: WatchlistStatusFilterProps) {
  return (
    <nav aria-label="Statusfilter" className={styles.filter}>
      <ul className={styles.list}>
        {STATUS_FILTERS.map((option) => {
          const count = counts?.[option.value];
          const current = option.value === active;
          return (
            <li key={option.value}>
              <Link
                href={hrefFor(option.value)}
                className={current ? `${styles.chip} ${styles.active}` : styles.chip}
                aria-current={current ? "page" : undefined}
              >
                {option.label}
                {typeof count === "number" ? <span className={styles.count}>{count}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
