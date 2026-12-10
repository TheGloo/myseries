import Link from "next/link";
import type { ReactNode } from "react";

import {
  type StatusFilter,
  WATCH_STATUS_OPTIONS,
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
  /** Optionales Bedienelement rechts neben der Überschrift einer Gruppe (z. B. «Sortieren»). */
  actionFor?: (status: WatchStatus, entries: WatchlistItem[]) => ReactNode;
  /** Ersetzt das Poster-Raster einer Gruppe, wenn ein Wert zurückkommt (z. B. Sortiermodus). */
  renderGroup?: (status: WatchStatus, entries: WatchlistItem[]) => ReactNode;
}

/**
 * Einträge nach Status gruppiert (Läuft, Geplant, Gesehen), jede Gruppe mit eigener Überschrift und
 * eigenem Poster-Raster. Leere Gruppen fallen weg. Die Überschrift verlinkt auf den Filter der
 * Gruppe; ist der Filter schon aktiv, führt sie zurück zu allen Gruppen.
 */
export function WatchlistGroups({
  items,
  filter,
  hrefFor,
  toGridItem,
  actionFor,
  renderGroup,
}: WatchlistGroupsProps) {
  // Reihenfolge wie WATCH_STATUS_OPTIONS: Läuft, Geplant, Gesehen.
  const groups = WATCH_STATUS_OPTIONS.filter(
    (option) => filter === "all" || option.value === filter,
  )
    .map((option) => ({
      ...option,
      entries: items.filter((item) => item.status === option.value),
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
          action={actionFor?.(group.value, group.entries)}
          content={renderGroup?.(group.value, group.entries)}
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
  action?: ReactNode;
  content?: ReactNode;
}

function Group({ status, label, entries, focused, href, toGridItem, action, content }: GroupProps) {
  const headingId = `watchlist-group-${status.toLowerCase()}`;
  return (
    <section aria-labelledby={headingId} className={styles.group} data-status={status}>
      <div className={styles.headingRow}>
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
        {action ? <div className={styles.action}>{action}</div> : null}
      </div>
      {content ?? <PosterGrid ariaLabel={label} items={entries.map(toGridItem)} />}
    </section>
  );
}
