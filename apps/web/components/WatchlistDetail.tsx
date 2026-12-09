"use client";

import Link from "next/link";
import { useState } from "react";

import { removeWatchlistItem, updateWatchlistItem } from "@/lib/watchlist-client";
import {
  isWatchStatus,
  type StatusFilter,
  WATCH_STATUS_OPTIONS,
  type Watchlist,
  watchlistErrorMessage,
  watchlistHref,
  type WatchlistItem,
} from "@/lib/watchlists";

import { PosterGrid } from "./PosterGrid";
import { watchlistGridItem } from "./watchlist-grid-item";
import styles from "./WatchlistDetail.module.css";
import { WatchlistEmptyState } from "./WatchlistEmptyState";
import { WatchlistStatusFilter } from "./WatchlistStatusFilter";

interface WatchlistDetailProps {
  watchlist: Watchlist;
  items: WatchlistItem[];
  /** Alle eigenen Listen (Ziele zum Verschieben). */
  lists: Watchlist[];
  filter: StatusFilter;
}

function countLabel(count: number): string {
  return count === 1 ? "1 Eintrag" : `${count} Einträge`;
}

/** Einträge einer Liste im Poster-Raster mit Statusfilter; Status ändern, verschieben, entfernen. */
export function WatchlistDetail({ watchlist, items, lists, filter }: WatchlistDetailProps) {
  const [entries, setEntries] = useState<WatchlistItem[]>(items);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const targets = lists.filter((list) => list.id !== watchlist.id);
  const [moveTargets, setMoveTargets] = useState<Record<string, string>>({});

  const visible = filter === "all" ? entries : entries.filter((item) => item.status === filter);
  const counts: Partial<Record<StatusFilter, number>> = { all: entries.length };
  for (const option of WATCH_STATUS_OPTIONS) {
    counts[option.value] = entries.filter((item) => item.status === option.value).length;
  }

  async function run<T>(
    item: WatchlistItem,
    action: () => Promise<{ ok: true; data: T } | { ok: false; error: { status: number } }>,
    onSuccess: (data: T) => void,
  ) {
    setError(null);
    setNotice(null);
    setPendingId(item.id);
    const result = await action();
    setPendingId(null);
    if (!result.ok) {
      setError(watchlistErrorMessage(result.error));
      return;
    }
    onSuccess(result.data);
  }

  function controlsFor(item: WatchlistItem) {
    const busy = pendingId === item.id;
    const target = moveTargets[item.id] ?? targets[0]?.id ?? "";
    return (
      <div className={styles.controls}>
        <div className={styles.field}>
          <label htmlFor={`status-${item.id}`} className={styles.label}>
            Status
          </label>
          <select
            id={`status-${item.id}`}
            aria-label={`Status von ${item.title.name}`}
            className={styles.select}
            value={item.status}
            disabled={busy}
            onChange={(event) => {
              const status = event.target.value;
              if (!isWatchStatus(status)) {
                return;
              }
              void run(
                item,
                () => updateWatchlistItem(watchlist.id, item.id, { status }),
                (data) => {
                  setEntries((current) =>
                    current.map((entry) =>
                      entry.id === item.id ? { ...entry, ...data.item } : entry,
                    ),
                  );
                  setNotice(`Status von «${item.title.name}» geändert.`);
                },
              );
            }}
          >
            {WATCH_STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        {targets.length > 0 ? (
          <div className={styles.field}>
            <label htmlFor={`move-${item.id}`} className={styles.label}>
              Verschieben nach
            </label>
            <div className={styles.moveRow}>
              <select
                id={`move-${item.id}`}
                aria-label={`Ziel-Liste für ${item.title.name}`}
                className={styles.select}
                value={target}
                disabled={busy}
                onChange={(event) => {
                  const value = event.target.value;
                  setMoveTargets((current) => ({ ...current, [item.id]: value }));
                }}
              >
                {targets.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={`btn btn-secondary ${styles.button}`}
                disabled={busy || !target}
                aria-label={`${item.title.name} verschieben`}
                onClick={() => {
                  const targetName = targets.find((list) => list.id === target)?.name;
                  void run(
                    item,
                    () => updateWatchlistItem(watchlist.id, item.id, { watchlistId: target }),
                    () => {
                      setEntries((current) => current.filter((entry) => entry.id !== item.id));
                      setNotice(
                        `«${item.title.name}» nach «${targetName ?? "andere Liste"}» verschoben.`,
                      );
                    },
                  );
                }}
              >
                Verschieben
              </button>
            </div>
          </div>
        ) : null}

        <button
          type="button"
          className={`btn btn-text ${styles.remove}`}
          disabled={busy}
          aria-label={`${item.title.name} entfernen`}
          onClick={() =>
            void run(
              item,
              () => removeWatchlistItem(watchlist.id, item.id),
              () => {
                setEntries((current) => current.filter((entry) => entry.id !== item.id));
                setNotice(`«${item.title.name}» aus der Liste entfernt.`);
              },
            )
          }
        >
          Entfernen
        </button>
      </div>
    );
  }

  return (
    <div className={styles.detail}>
      <p className={styles.count}>{countLabel(entries.length)}</p>

      <WatchlistStatusFilter
        active={filter}
        hrefFor={(value) => watchlistHref(watchlist.id, value)}
        counts={counts}
      />

      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="notice">
          {notice}
        </p>
      ) : null}

      {visible.length === 0 ? (
        entries.length === 0 ? (
          <WatchlistEmptyState
            title="Diese Liste ist noch leer."
            action={
              <Link href="/search" className="btn btn-primary">
                Titel suchen
              </Link>
            }
          >
            Suche nach Filmen und Serien und füge sie über die Titel-Detailseite hinzu.
          </WatchlistEmptyState>
        ) : (
          <WatchlistEmptyState
            title="Keine Einträge mit diesem Status."
            action={
              <Link href={watchlistHref(watchlist.id)} className="btn btn-secondary">
                Filter zurücksetzen
              </Link>
            }
          />
        )
      ) : (
        <PosterGrid
          ariaLabel="Einträge"
          items={visible.map((item) => watchlistGridItem(item, controlsFor(item)))}
        />
      )}
    </div>
  );
}
