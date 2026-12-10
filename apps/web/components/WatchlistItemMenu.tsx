"use client";

import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { WATCH_STATUS_OPTIONS, type WatchStatus } from "@/lib/watchlists";

import styles from "./WatchlistItemMenu.module.css";

/** Mindestabstand des Menüs zum linken Fensterrand; sonst geht es linksbündig auf. */
const VIEWPORT_MARGIN = 8;

function menuItemsOf(menu: HTMLElement | null): HTMLElement[] {
  return Array.from(
    menu?.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]') ?? [],
  );
}

export interface WatchlistMoveTarget {
  id: string;
  name: string;
}

interface WatchlistItemMenuProps {
  /** Titelname, beschriftet Button und Menü («Aktionen für …»). */
  name: string;
  status: WatchStatus;
  /** Andere eigene Listen; ohne Ziele entfällt der Abschnitt «Verschieben nach». */
  targets: WatchlistMoveTarget[];
  /** Läuft gerade eine Aktion für den Eintrag, ist der Button gesperrt. */
  busy: boolean;
  onStatusChange: (status: WatchStatus) => void;
  onMove: (target: WatchlistMoveTarget) => void;
  onRemove: () => void;
}

/**
 * Drei-Punkte-Menü eines Watchlist-Eintrags (oben rechts auf dem Poster): Status ändern, in eine
 * andere Liste verschieben, entfernen. Menü-Button nach WAI-ARIA: Pfeiltasten, Pos1/Ende, Escape
 * (Fokus zurück auf den Button), Tab und Klick ausserhalb schliessen das Menü.
 */
export function WatchlistItemMenu({
  name,
  status,
  targets,
  busy,
  onStatusChange,
  onMove,
  onRemove,
}: WatchlistItemMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const label = `Aktionen für ${name}`;

  function close(restoreFocus: boolean) {
    setOpen(false);
    if (restoreFocus) {
      buttonRef.current?.focus();
    }
  }

  // Beim Öffnen: ragt das Menü links aus dem Fenster (linke Spalte auf dem Handy), geht es
  // linksbündig auf. Danach den Fokus auf den ersten Eintrag setzen.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) {
      return;
    }
    const rect = menu.getBoundingClientRect();
    if (rect.width > 0 && rect.left < VIEWPORT_MARGIN) {
      menu.dataset.align = "start";
    }
    menuItemsOf(menu)[0]?.focus();
  }, [open]);

  // Klick ausserhalb schliesst das Menü (Fokus bleibt, wo der Klick ihn hingesetzt hat).
  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = menuItemsOf(menuRef.current);
    const index = items.indexOf(document.activeElement as HTMLElement);
    const focusAt = (next: number) => items[(next + items.length) % items.length]?.focus();
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusAt(index + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        focusAt(index < 0 ? -1 : index - 1);
        break;
      case "Home":
        event.preventDefault();
        focusAt(0);
        break;
      case "End":
        event.preventDefault();
        focusAt(-1);
        break;
      case "Escape":
        event.preventDefault();
        close(true);
        break;
      case "Tab":
        // Fokus auf den Button, damit Tab von dort zum nächsten Element weitergeht.
        close(true);
        break;
    }
  }

  function onButtonKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  }

  function choose(action: () => void) {
    close(true);
    action();
  }

  return (
    <div className={styles.container} ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.trigger}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-busy={busy || undefined}
        disabled={busy}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={onButtonKeyDown}
      >
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </svg>
      </button>

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          className={styles.menu}
          onKeyDown={onMenuKeyDown}
        >
          <div role="group" aria-labelledby={`${menuId}-status`}>
            <div id={`${menuId}-status`} className={styles.heading}>
              Status
            </div>
            {WATCH_STATUS_OPTIONS.map((option) => {
              const checked = option.value === status;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={checked}
                  tabIndex={-1}
                  className={styles.item}
                  onClick={() =>
                    choose(() => {
                      if (!checked) {
                        onStatusChange(option.value);
                      }
                    })
                  }
                >
                  <svg
                    aria-hidden="true"
                    className={styles.check}
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                  >
                    <path
                      d="m5 12.5 4.5 4.5L19 7.5"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  {option.label}
                </button>
              );
            })}
          </div>

          {targets.length > 0 ? (
            <>
              <div role="separator" className={styles.separator} />
              <div role="group" aria-labelledby={`${menuId}-move`}>
                <div id={`${menuId}-move`} className={styles.heading}>
                  Verschieben nach
                </div>
                {targets.map((target) => (
                  <button
                    key={target.id}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className={styles.item}
                    onClick={() => choose(() => onMove(target))}
                  >
                    {target.name}
                  </button>
                ))}
              </div>
            </>
          ) : null}

          <div role="separator" className={styles.separator} />
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={`${styles.item} ${styles.danger}`}
            onClick={() => choose(onRemove)}
          >
            Entfernen
          </button>
        </div>
      ) : null}
    </div>
  );
}
