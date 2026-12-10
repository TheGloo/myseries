"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { MicIcon } from "./MicIcon";

import { ratingErrorMessage, saveRating } from "@/lib/ratings";
import { removeWatchlistItem, savePlannedOrder, updateWatchlistItem } from "@/lib/watchlist-client";
import {
  sortWatchlistItems,
  type StatusFilter,
  WATCH_STATUS_OPTIONS,
  type Watchlist,
  watchlistErrorMessage,
  watchlistHref,
  type WatchlistItem,
} from "@/lib/watchlists";

import { PlannedOrderEditor } from "./PlannedOrderEditor";
import { watchlistGridItem } from "./watchlist-grid-item";
import styles from "./WatchlistDetail.module.css";
import { WatchlistEmptyState } from "./WatchlistEmptyState";
import { WatchlistGroups } from "./WatchlistGroups";
import { WatchlistItemMenu } from "./WatchlistItemMenu";
import { VoiceImport } from "./VoiceImport";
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

/**
 * Einträge einer Liste nach Status gruppiert (Geplant, Läuft, Gesehen) mit Statusfilter; ein Klick
 * auf die Überschrift einer Gruppe filtert auf sie. Status ändern, verschieben und entfernen
 * über das Drei-Punkte-Menü oben rechts auf jedem Poster.
 */
export function WatchlistDetail({ watchlist, items, lists, filter }: WatchlistDetailProps) {
  const [entries, setEntries] = useState<WatchlistItem[]>(items);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [orderState, setOrderState] = useState<"idle" | "saving" | "saved">("idle");
  const targets = lists.filter((list) => list.id !== watchlist.id);

  // Reihenfolge «Geplant»: zuletzt gespeicherte und noch zu speichernde Reihenfolge.
  const savedOrder = useRef<string[] | null>(null);
  const queuedOrder = useRef<string[] | null>(null);
  const savingOrder = useRef(false);

  const sorted = sortWatchlistItems(entries);
  const visible = filter === "all" ? sorted : sorted.filter((item) => item.status === filter);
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

  async function rate(item: WatchlistItem, score: number | null) {
    const previous = item.score ?? null;
    const apply = (value: number | null) =>
      setEntries((current) =>
        current.map((entry) => (entry.id === item.id ? { ...entry, score: value } : entry)),
      );
    setError(null);
    setNotice(null);
    apply(score);
    setPendingId(item.id);
    const result = await saveRating(item.titleId, score);
    setPendingId(null);
    if (!result.ok) {
      apply(previous);
      setError(ratingErrorMessage(result.error));
    }
  }

  function applyOrder(ids: string[]) {
    setEntries((current) =>
      current.map((entry) => {
        const index = ids.indexOf(entry.id);
        return index === -1 ? entry : { ...entry, position: index };
      }),
    );
  }

  /** Neue Reihenfolge sofort anzeigen und speichern; schnelle Folgeänderungen werden gebündelt. */
  async function reorderPlanned(ids: string[]) {
    savedOrder.current ??= sorted
      .filter((item) => item.status === "PLANNED")
      .map((item) => item.id);
    applyOrder(ids);
    setError(null);
    setNotice(null);
    queuedOrder.current = ids;
    if (savingOrder.current) {
      return;
    }
    savingOrder.current = true;
    setOrderState("saving");
    while (queuedOrder.current) {
      const next = queuedOrder.current;
      queuedOrder.current = null;
      const result = await savePlannedOrder(watchlist.id, next);
      if (!result.ok) {
        queuedOrder.current = null;
        applyOrder(savedOrder.current);
        setError(watchlistErrorMessage(result.error));
        setOrderState("idle");
        savingOrder.current = false;
        return;
      }
      savedOrder.current = next;
    }
    savingOrder.current = false;
    setOrderState("saved");
  }

  function menuFor(item: WatchlistItem) {
    return (
      <WatchlistItemMenu
        name={item.title.name}
        status={item.status}
        targets={targets}
        busy={pendingId === item.id}
        onStatusChange={(status) =>
          void run(
            item,
            () => updateWatchlistItem(watchlist.id, item.id, { status }),
            (data) => {
              setEntries((current) =>
                current.map((entry) => (entry.id === item.id ? { ...entry, ...data.item } : entry)),
              );
              setNotice(`Status von «${item.title.name}» geändert.`);
            },
          )
        }
        onMove={(target) =>
          void run(
            item,
            () => updateWatchlistItem(watchlist.id, item.id, { watchlistId: target.id }),
            () => {
              setEntries((current) => current.filter((entry) => entry.id !== item.id));
              setNotice(`«${item.title.name}» nach «${target.name}» verschoben.`);
            },
          )
        }
        onRemove={() =>
          void run(
            item,
            () => removeWatchlistItem(watchlist.id, item.id),
            () => {
              setEntries((current) => current.filter((entry) => entry.id !== item.id));
              setNotice(`«${item.title.name}» aus der Liste entfernt.`);
            },
          )
        }
      />
    );
  }

  return (
    <div className={styles.detail}>
      <div className={styles.toolbar}>
        <p className={styles.count}>{countLabel(entries.length)}</p>
        {voiceOpen ? null : (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setNotice(null);
              setError(null);
              setVoiceOpen(true);
            }}
          >
            <MicIcon />
            Per Sprache eintragen
          </button>
        )}
      </div>

      {voiceOpen ? (
        <VoiceImport
          watchlist={watchlist}
          items={entries}
          onClose={() => setVoiceOpen(false)}
          onSaved={(changed, summary) => {
            setEntries((current) => {
              const mine = changed.filter((item) => item.watchlistId === watchlist.id);
              const known = new Set(current.map((entry) => entry.id));
              const updated = current.map(
                (entry) => mine.find((item) => item.id === entry.id) ?? entry,
              );
              return [...mine.filter((item) => !known.has(item.id)), ...updated];
            });
            setNotice(summary);
          }}
        />
      ) : null}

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
              <Link href="/" className="btn btn-primary">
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
        <WatchlistGroups
          items={visible}
          filter={filter}
          hrefFor={(value) => watchlistHref(watchlist.id, value)}
          toGridItem={(item) =>
            watchlistGridItem(item, menuFor(item), {
              busy: pendingId === item.id,
              onChange: (score) => void rate(item, score),
            })
          }
          actionFor={(status, group) =>
            status === "PLANNED" && (group.length > 1 || sorting) ? (
              <button
                type="button"
                className={sorting ? "btn btn-primary" : "btn btn-secondary"}
                aria-pressed={sorting}
                onClick={() => {
                  setSorting((value) => !value);
                  setOrderState("idle");
                }}
              >
                {sorting ? (
                  "Fertig"
                ) : (
                  <>
                    <SortIcon /> Reihenfolge
                  </>
                )}
              </button>
            ) : null
          }
          renderGroup={(status, group) =>
            status === "PLANNED" && sorting ? (
              <>
                <p className={styles.sortHint}>
                  Zieh am Griff oder tippe auf die Pfeile. Ganz oben steht, was du als Nächstes
                  schaust.{" "}
                  <span className={styles.sortState} aria-live="polite">
                    {orderState === "saving"
                      ? "Speichert …"
                      : orderState === "saved"
                        ? "Gespeichert."
                        : ""}
                  </span>
                </p>
                <PlannedOrderEditor items={group} onReorder={(ids) => void reorderPlanned(ids)} />
              </>
            ) : undefined
          }
        />
      )}
    </div>
  );
}

/** Symbol «Reihenfolge» (dekorativ). */
function SortIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"
      />
    </svg>
  );
}
