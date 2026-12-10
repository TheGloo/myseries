"use client";

import Image from "next/image";
import Link from "next/link";
import { type FormEvent, useState } from "react";

import { tmdbImageUrl } from "@/lib/format";
import { createWatchlist, deleteWatchlist, renameWatchlist } from "@/lib/watchlist-client";
import {
  previewPostersOf,
  validateWatchlistName,
  WATCHLIST_PREVIEW_POSTERS,
  type Watchlist,
  WATCHLIST_NAME_MAX_LENGTH,
  watchlistErrorMessage,
  watchlistHref,
} from "@/lib/watchlists";

import { WatchlistEmptyState } from "./WatchlistEmptyState";
import styles from "./WatchlistOverview.module.css";

/** Anzahl Poster-Plätze in der Vorschau einer Karte. */
const PREVIEW_SLOTS = WATCHLIST_PREVIEW_POSTERS;

function countLabel(count: number): string {
  return count === 1 ? "1 Eintrag" : `${count} Einträge`;
}

/**
 * Postervorschau einer Liste (rein dekorativ, `aria-hidden`): die Poster der zuletzt
 * hinzugefügten Einträge aus `previewPosters` (w185 via next/image). Übrige Plätze zeigen eine
 * gefüllte Platzhalterfläche, solange die Liste weitere Einträge (ohne Poster) hat, sonst eine
 * leere. Die Plätze haben fest 2:3, das Bild füllt sie aus (kein Layout-Sprung beim Laden).
 */
function PosterPreview({ list }: { list: Watchlist }) {
  const posters = previewPostersOf(list);
  const filled = Math.min(Math.max(list.itemCount, posters.length, 0), PREVIEW_SLOTS);
  return (
    <span className={styles.preview} aria-hidden="true" data-testid="poster-preview">
      {Array.from({ length: PREVIEW_SLOTS }, (_, index) => {
        const src = tmdbImageUrl(posters[index] ?? null, "w185");
        if (src) {
          return (
            <span key={index} className={`${styles.slot} ${styles.slotImage}`}>
              <Image src={src} alt="" fill sizes="185px" className={styles.slotPoster} />
            </span>
          );
        }
        return (
          <span
            key={index}
            className={index < filled ? `${styles.slot} ${styles.slotFilled}` : styles.slot}
            data-slot={index < filled ? "filled" : "empty"}
          />
        );
      })}
    </span>
  );
}

/** Übersicht der eigenen Watchlists als Karten: anlegen, umbenennen, löschen (mit Bestätigung). */
export function WatchlistOverview({ initial }: { initial: Watchlist[] }) {
  const [lists, setLists] = useState<Watchlist[]>(initial);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  function reset() {
    setError(null);
    setNotice(null);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    reset();
    const invalid = validateWatchlistName(newName);
    if (invalid) {
      setError(invalid);
      return;
    }
    setPending(true);
    const result = await createWatchlist(newName);
    setPending(false);
    if (!result.ok) {
      setError(watchlistErrorMessage(result.error));
      return;
    }
    const created = result.data.watchlist;
    setLists((current) => [...current, created]);
    setNewName("");
    setNotice(`Liste «${created.name}» angelegt.`);
  }

  async function handleRename(event: FormEvent<HTMLFormElement>, list: Watchlist) {
    event.preventDefault();
    reset();
    const invalid = validateWatchlistName(editName);
    if (invalid) {
      setError(invalid);
      return;
    }
    setPending(true);
    const result = await renameWatchlist(list.id, editName);
    setPending(false);
    if (!result.ok) {
      setError(watchlistErrorMessage(result.error));
      return;
    }
    const updated = result.data.watchlist;
    setLists((current) => current.map((entry) => (entry.id === list.id ? updated : entry)));
    setEditingId(null);
    setNotice(`Liste in «${updated.name}» umbenannt.`);
  }

  async function handleDelete(list: Watchlist) {
    reset();
    setPending(true);
    const result = await deleteWatchlist(list.id);
    setPending(false);
    setConfirmDeleteId(null);
    if (!result.ok) {
      setError(watchlistErrorMessage(result.error));
      return;
    }
    setLists((current) => current.filter((entry) => entry.id !== list.id));
    setNotice(`Liste «${list.name}» gelöscht.`);
  }

  const allEmpty = lists.every((list) => list.itemCount === 0);

  return (
    <div className={styles.overview}>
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

      {lists.length === 0 ? (
        <WatchlistEmptyState
          title="Du hast noch keine Listen."
          action={
            <Link href="/search" className="btn btn-primary">
              Titel suchen
            </Link>
          }
        >
          Lege unten eine Liste an oder suche nach Filmen und Serien, um sie zu merken.
        </WatchlistEmptyState>
      ) : (
        <>
          <ul className={styles.grid} aria-label="Deine Listen">
            {lists.map((list) => (
              <li key={list.id} className={`card ${styles.card}`}>
                {editingId === list.id ? (
                  <form
                    className={styles.renameForm}
                    onSubmit={(event) => handleRename(event, list)}
                    noValidate
                  >
                    <label htmlFor={`rename-${list.id}`} className={styles.renameLabel}>
                      Neuer Name für «{list.name}»
                    </label>
                    <input
                      id={`rename-${list.id}`}
                      className={styles.input}
                      value={editName}
                      maxLength={WATCHLIST_NAME_MAX_LENGTH}
                      onChange={(event) => setEditName(event.target.value)}
                    />
                    <span className={styles.actions}>
                      <button type="submit" className="btn btn-primary" disabled={pending}>
                        Speichern
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => setEditingId(null)}
                      >
                        Abbrechen
                      </button>
                    </span>
                  </form>
                ) : (
                  <>
                    <PosterPreview list={list} />
                    <span className={styles.header}>
                      <Link href={watchlistHref(list.id)} className={styles.link}>
                        {list.name}
                      </Link>
                      {list.isDefault ? <span className="badge">Standard</span> : null}
                    </span>
                    <span className={styles.count}>{countLabel(list.itemCount)}</span>
                    <span className={styles.actions}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        aria-label={`«${list.name}» umbenennen`}
                        onClick={() => {
                          reset();
                          setConfirmDeleteId(null);
                          setEditingId(list.id);
                          setEditName(list.name);
                        }}
                      >
                        Umbenennen
                      </button>
                      {list.isDefault ? null : confirmDeleteId === list.id ? (
                        <span
                          role="group"
                          aria-label={`Löschen von «${list.name}» bestätigen`}
                          className={styles.confirm}
                        >
                          <span>Wirklich löschen? Alle Einträge gehen verloren.</span>{" "}
                          <span className={styles.actions}>
                            <button
                              type="button"
                              className="btn btn-danger"
                              disabled={pending}
                              onClick={() => handleDelete(list)}
                            >
                              Ja, löschen
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Abbrechen
                            </button>
                          </span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-text"
                          aria-label={`«${list.name}» löschen`}
                          onClick={() => {
                            reset();
                            setEditingId(null);
                            setConfirmDeleteId(list.id);
                          }}
                        >
                          Löschen
                        </button>
                      )}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
          {allEmpty ? (
            <p className={styles.hint}>
              Deine Listen sind noch leer. <Link href="/search">Titel suchen</Link> und über die
              Titel-Detailseite hinzufügen.
            </p>
          ) : null}
        </>
      )}

      <section aria-labelledby="neue-liste" className={`card ${styles.create}`}>
        <h2 id="neue-liste" className={styles.createHeading}>
          Neue Liste
        </h2>
        <form className={styles.createForm} onSubmit={handleCreate} noValidate>
          <label htmlFor="new-watchlist-name" className={styles.renameLabel}>
            Name
          </label>
          <input
            id="new-watchlist-name"
            className={styles.input}
            value={newName}
            maxLength={WATCHLIST_NAME_MAX_LENGTH}
            onChange={(event) => setNewName(event.target.value)}
          />
          <button type="submit" className="btn btn-primary" disabled={pending}>
            Liste anlegen
          </button>
        </form>
      </section>
    </div>
  );
}
