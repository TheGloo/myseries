"use client";

import Image from "next/image";
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";

import { releaseYear, tmdbImageUrl } from "@/lib/format";
import { moveItem, type WatchlistItem } from "@/lib/watchlists";

import styles from "./PlannedOrderEditor.module.css";
import { titleInitials } from "./PosterGrid";

interface PlannedOrderEditorProps {
  /** Geplante Einträge in der aktuellen Reihenfolge. */
  items: WatchlistItem[];
  /** Neue Reihenfolge (alle IDs, erster zuerst), nach jedem abgeschlossenen Verschieben. */
  onReorder: (itemIds: string[]) => void;
  busy?: boolean;
}

/** Abstand zum Fensterrand, ab dem beim Ziehen automatisch gescrollt wird (px). */
const AUTO_SCROLL_EDGE = 72;

/**
 * Sortiermodus von «Geplant»: kompakte Liste mit Nummer, kleinem Poster und Titel. Umsortieren per
 * Griff (Ziehen mit Maus, Finger oder Stift; Pfeiltasten auf dem Griff) oder mit den Knöpfen
 * «Nach oben» und «Nach unten». Jede abgeschlossene Änderung meldet die ganze Reihenfolge.
 */
export function PlannedOrderEditor({ items, onReorder, busy = false }: PlannedOrderEditorProps) {
  // Nur während des Ziehens eine eigene Reihenfolge; sonst gilt `items`.
  const [dragOrder, setDragOrder] = useState<WatchlistItem[] | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const rows = useRef(new Map<string, HTMLLIElement>());
  const dragOrderRef = useRef<WatchlistItem[]>([]);
  const startOrder = useRef<string[]>([]);
  const pointerY = useRef(0);
  const scrollFrame = useRef<number | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const order = dragOrder ?? items;

  useEffect(
    () => () => {
      cleanup.current?.();
      if (scrollFrame.current !== null) {
        cancelAnimationFrame(scrollFrame.current);
      }
    },
    [],
  );

  function apply(next: WatchlistItem[]) {
    dragOrderRef.current = next;
    setDragOrder(next);
  }

  function commit(next: WatchlistItem[], moved: WatchlistItem) {
    const ids = next.map((item) => item.id);
    const index = ids.indexOf(moved.id);
    setAnnouncement(`«${moved.title.name}» ist jetzt auf Platz ${index + 1} von ${ids.length}.`);
    onReorder(ids);
  }

  function moveBy(item: WatchlistItem, delta: number) {
    const from = items.findIndex((entry) => entry.id === item.id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= items.length) {
      return;
    }
    commit(moveItem(items, from, to), item);
  }

  /** Ziel-Index des gezogenen Eintrags anhand der Mitte der übrigen Zeilen. */
  function reorderTo(clientY: number, id: string) {
    const current = dragOrderRef.current;
    const others = current.filter((item) => item.id !== id);
    let target = others.length;
    for (let index = 0; index < others.length; index += 1) {
      const row = rows.current.get(others[index]!.id);
      if (!row) continue;
      const rect = row.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        target = index;
        break;
      }
    }
    const from = current.findIndex((item) => item.id === id);
    if (from !== target) {
      apply(moveItem(current, from, target));
    }
  }

  function autoScroll() {
    scrollFrame.current = null;
    if (dragIdRef.current === null) return;
    const y = pointerY.current;
    let delta = 0;
    if (y < AUTO_SCROLL_EDGE) {
      delta = -Math.ceil((AUTO_SCROLL_EDGE - y) / 6);
    } else if (y > window.innerHeight - AUTO_SCROLL_EDGE) {
      delta = Math.ceil((y - (window.innerHeight - AUTO_SCROLL_EDGE)) / 6);
    }
    if (delta !== 0) {
      window.scrollBy(0, delta);
      reorderTo(y, dragIdRef.current);
      scrollFrame.current = requestAnimationFrame(autoScroll);
    }
  }

  /**
   * Ziehen über Fenster-Listener statt Pointer-Capture: beim Umsortieren verschiebt React die
   * Zeilen im DOM, was eine Capture auf dem Griff aufheben kann.
   */
  function onPointerDown(event: PointerEvent<HTMLButtonElement>, item: WatchlistItem) {
    if (busy || dragIdRef.current !== null) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    const pointerId = event.pointerId;
    startOrder.current = items.map((entry) => entry.id);
    apply(items);
    dragIdRef.current = item.id;
    pointerY.current = event.clientY;
    setDragId(item.id);

    const move = (moveEvent: globalThis.PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      moveEvent.preventDefault();
      pointerY.current = moveEvent.clientY;
      reorderTo(moveEvent.clientY, item.id);
      if (scrollFrame.current === null) {
        scrollFrame.current = requestAnimationFrame(autoScroll);
      }
    };
    const up = (upEvent: globalThis.PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;
      endDrag(item, upEvent.type === "pointercancel");
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    cleanup.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      cleanup.current = null;
    };
  }

  function endDrag(item: WatchlistItem, cancelled: boolean) {
    if (dragIdRef.current !== item.id) return;
    cleanup.current?.();
    dragIdRef.current = null;
    setDragId(null);
    const final = dragOrderRef.current;
    setDragOrder(null);
    if (cancelled) {
      return;
    }
    if (final.map((entry) => entry.id).join() !== startOrder.current.join()) {
      commit(final, item);
    }
  }

  function onHandleKey(event: KeyboardEvent<HTMLButtonElement>, item: WatchlistItem) {
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      moveBy(item, event.key === "ArrowUp" ? -1 : 1);
    }
  }

  return (
    <div className={styles.editor}>
      <ol className={styles.list} aria-label="Reihenfolge von «Geplant»" aria-busy={busy}>
        {order.map((item, index) => {
          const poster = tmdbImageUrl(item.title.posterPath, "w92");
          const year = releaseYear(item.title.releaseDate);
          return (
            <li
              key={item.id}
              ref={(node) => {
                if (node) rows.current.set(item.id, node);
                else rows.current.delete(item.id);
              }}
              className={styles.row}
              data-dragging={dragId === item.id ? "true" : undefined}
            >
              <span className={styles.rank} aria-hidden="true">
                {index + 1}
              </span>
              <span className={styles.poster}>
                {poster ? (
                  <Image src={poster} alt="" fill sizes="48px" className={styles.image} />
                ) : (
                  <span className={styles.placeholder} aria-hidden="true">
                    {titleInitials(item.title.name)}
                  </span>
                )}
              </span>
              <span className={styles.text}>
                <span className={styles.name}>{item.title.name}</span>
                {year ? <span className={styles.year}>{year}</span> : null}
              </span>
              <span className={styles.buttons}>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={`«${item.title.name}» nach oben`}
                  disabled={busy || index === 0}
                  onClick={() => moveBy(item, -1)}
                >
                  <Arrow up />
                </button>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={`«${item.title.name}» nach unten`}
                  disabled={busy || index === order.length - 1}
                  onClick={() => moveBy(item, 1)}
                >
                  <Arrow />
                </button>
                <button
                  type="button"
                  className={`${styles.iconButton} ${styles.handle}`}
                  aria-label={`«${item.title.name}» verschieben (ziehen oder Pfeiltasten)`}
                  aria-roledescription="Ziehgriff"
                  disabled={busy}
                  onPointerDown={(event) => onPointerDown(event, item)}
                  onKeyDown={(event) => onHandleKey(event, item)}
                >
                  <Grip />
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}

function Arrow({ up = false }: { up?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        d={up ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"}
      />
    </svg>
  );
}

function Grip() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <g fill="currentColor">
        <circle cx="9" cy="6" r="1.6" />
        <circle cx="15" cy="6" r="1.6" />
        <circle cx="9" cy="12" r="1.6" />
        <circle cx="15" cy="12" r="1.6" />
        <circle cx="9" cy="18" r="1.6" />
        <circle cx="15" cy="18" r="1.6" />
      </g>
    </svg>
  );
}
