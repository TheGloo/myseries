"use client";

import Link from "next/link";
import { useState } from "react";

import { releaseYear } from "@/lib/format";
import { removeWatchlistItem, updateWatchlistItem } from "@/lib/watchlist-client";
import {
  isWatchStatus,
  STATUS_FILTERS,
  type StatusFilter,
  titleHref,
  WATCH_STATUS_OPTIONS,
  type Watchlist,
  watchlistErrorMessage,
  watchlistHref,
  type WatchlistItem,
} from "@/lib/watchlists";

import { Poster } from "./Poster";

interface WatchlistDetailProps {
  watchlist: Watchlist;
  items: WatchlistItem[];
  /** Alle eigenen Listen (Ziele zum Verschieben). */
  lists: Watchlist[];
  filter: StatusFilter;
}

/** Einträge einer Liste mit Statusfilter; Status ändern, verschieben, entfernen. */
export function WatchlistDetail({ watchlist, items, lists, filter }: WatchlistDetailProps) {
  const [entries, setEntries] = useState<WatchlistItem[]>(items);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const targets = lists.filter((list) => list.id !== watchlist.id);
  const [moveTargets, setMoveTargets] = useState<Record<string, string>>({});

  const visible = filter === "all" ? entries : entries.filter((item) => item.status === filter);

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

  return (
    <div className="watchlist-detail">
      <nav aria-label="Statusfilter" className="status-filter">
        {STATUS_FILTERS.map((option) => (
          <Link
            key={option.value}
            href={watchlistHref(watchlist.id, option.value)}
            aria-current={option.value === filter ? "page" : undefined}
          >
            {option.label}
          </Link>
        ))}
      </nav>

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
        <p>
          {entries.length === 0
            ? "Diese Liste ist noch leer. Füge Titel über die Titel-Detailseite hinzu."
            : "Keine Einträge mit diesem Status."}
        </p>
      ) : (
        <ul className="watchlist-items" aria-label="Einträge">
          {visible.map((item) => {
            const year = releaseYear(item.title.releaseDate);
            const busy = pendingId === item.id;
            const target = moveTargets[item.id] ?? targets[0]?.id ?? "";
            return (
              <li key={item.id} className="watchlist-item">
                <Poster path={item.title.posterPath} name={item.title.name} width={92} />
                <div className="watchlist-item-body">
                  <p className="watchlist-item-name">
                    <Link href={titleHref(item.title)}>{item.title.name}</Link>
                    {year ? <span className="search-result-year"> ({year})</span> : null}
                  </p>
                  <div className="watchlist-item-actions">
                    <label htmlFor={`status-${item.id}`}>Status</label>
                    <select
                      id={`status-${item.id}`}
                      aria-label={`Status von ${item.title.name}`}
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

                    {targets.length > 0 ? (
                      <>
                        <label htmlFor={`move-${item.id}`}>Verschieben nach</label>
                        <select
                          id={`move-${item.id}`}
                          aria-label={`Ziel-Liste für ${item.title.name}`}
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
                          disabled={busy || !target}
                          aria-label={`${item.title.name} verschieben`}
                          onClick={() => {
                            const targetName = targets.find((list) => list.id === target)?.name;
                            void run(
                              item,
                              () =>
                                updateWatchlistItem(watchlist.id, item.id, { watchlistId: target }),
                              () => {
                                setEntries((current) =>
                                  current.filter((entry) => entry.id !== item.id),
                                );
                                setNotice(
                                  `«${item.title.name}» nach «${targetName ?? "andere Liste"}» verschoben.`,
                                );
                              },
                            );
                          }}
                        >
                          Verschieben
                        </button>
                      </>
                    ) : null}

                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`${item.title.name} entfernen`}
                      onClick={() =>
                        void run(
                          item,
                          () => removeWatchlistItem(watchlist.id, item.id),
                          () => {
                            setEntries((current) =>
                              current.filter((entry) => entry.id !== item.id),
                            );
                            setNotice(`«${item.title.name}» aus der Liste entfernt.`);
                          },
                        )
                      }
                    >
                      Entfernen
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
