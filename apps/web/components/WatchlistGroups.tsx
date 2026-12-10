import Link from "next/link";

import {
  type StatusFilter,
  WATCH_STATUS_LABELS,
  type WatchlistItem,
  type WatchStatus,
} from "@/lib/watchlists";

import { PosterGrid, type PosterGridItem } from "./PosterGrid";
import styles from "./WatchlistGroups.module.css";

interface WatchlistGroupsProps {
  items: WatchlistItem[];
  /** Aktiver Filter: «all» zeigt alle Gruppen, sonst nur die gewählte. */
  filter: StatusFilter;
  /** URL je Filter, z. B. `watchlistHref(id, filter)`. */
  hrefFor: (filter: StatusFilter) => string;
  /** Eintrag als Poster, z. B. `watchlistGridItem(item, menu)`. */
  toGridItem: (item: WatchlistItem) => PosterGridItem;
}

/** Reihenfolge der Gruppen: Laufendes zuerst, dann Geplantes, zuletzt Gesehenes. */
const GROUP_ORDER: readonly WatchStatus[] = ["WATCHING", "PLANNED", "WATCHED"];

/**
 * Einträge nach Status gruppiert (Läuft, Geplant, Gesehen), jede Gruppe mit eigener Überschrift und
 * eigenem Poster-Raster. Leere Gruppen fallen weg. Die Überschrift verlinkt auf den Filter der
 * Gruppe; ist der Filter schon aktiv, führt sie zurück zu allen Gruppen.
 */
export function WatchlistGroups({ items, filter, hrefFor, toGridItem }: WatchlistGroupsProps) {
  const groups = GROUP_ORDER.filter((status) => filter === "all" || status === filter)
    .map((status) => ({
      value: status,
      label: WATCH_STATUS_LABELS[status],
      entries: items.filter((item) => item.status === status),
    }))
    .filter((group) => group.entries.length > 0);

  return (
    <div className={styles.groups}>
      {groups.map((group) => (
        <Group
          key={group.value}
          status={group.value}
          label={group.label}
          entries={group.entries}
          focused={filter !== "all"}
          href={hrefFor(filter === "all" ? group.value : "all")}
          toGridItem={toGridItem}
        />
      ))}
    </div>
  );
}

interface GroupProps {
  status: WatchStatus;
  label: string;
  entries: WatchlistItem[];
  /** Nur diese Gruppe ist sichtbar (Filter aktiv). */
  focused: boolean;
  href: string;
  toGridItem: (item: WatchlistItem) => PosterGridItem;
}

function Group({ status, label, entries, focused, href, toGridItem }: GroupProps) {
  const headingId = `watchlist-group-${status.toLowerCase()}`;
  return (
    <section aria-labelledby={headingId} className={styles.group} data-status={status}>
      <h2 id={headingId} className={styles.heading}>
        <Link
          href={href}
          className={styles.headingLink}
          title={focused ? "Alle Gruppen anzeigen" : `Nur «${label}» anzeigen`}
        >
          <span className={styles.dot} aria-hidden="true" />
          <span>{label}</span>
          <span className={styles.count}>{entries.length}</span>
          <span className={styles.hint} aria-hidden="true">
            {focused ? "Alle anzeigen" : "›"}
          </span>
        </Link>
      </h2>
      <PosterGrid ariaLabel={label} items={entries.map(toGridItem)} />
    </section>
  );
}
