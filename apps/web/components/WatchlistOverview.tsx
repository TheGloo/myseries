"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";

import { createWatchlist, deleteWatchlist, renameWatchlist } from "@/lib/watchlist-client";
import {
  validateWatchlistName,
  type Watchlist,
  WATCHLIST_NAME_MAX_LENGTH,
  watchlistErrorMessage,
  watchlistHref,
} from "@/lib/watchlists";

function countLabel(count: number): string {
  return count === 1 ? "1 Eintrag" : `${count} Einträge`;
}

/** Übersicht der eigenen Watchlists: anlegen, umbenennen, löschen (mit Bestätigung). */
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

  return (
    <div className="watchlists">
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
        <p>Du hast noch keine Listen.</p>
      ) : (
        <ul className="watchlist-list" aria-label="Deine Listen">
          {lists.map((list) => (
            <li key={list.id} className="watchlist-row">
              {editingId === list.id ? (
                <form
                  className="inline-form"
                  onSubmit={(event) => handleRename(event, list)}
                  noValidate
                >
                  <label htmlFor={`rename-${list.id}`}>Neuer Name für «{list.name}»</label>
                  <input
                    id={`rename-${list.id}`}
                    value={editName}
                    maxLength={WATCHLIST_NAME_MAX_LENGTH}
                    onChange={(event) => setEditName(event.target.value)}
                  />
                  <button type="submit" disabled={pending}>
                    Speichern
                  </button>
                  <button type="button" onClick={() => setEditingId(null)}>
                    Abbrechen
                  </button>
                </form>
              ) : (
                <>
                  <span className="watchlist-name">
                    <Link href={watchlistHref(list.id)}>{list.name}</Link>
                    {list.isDefault ? <span className="badge badge-default">Standard</span> : null}
                  </span>
                  <span className="watchlist-count">{countLabel(list.itemCount)}</span>
                  <span className="watchlist-actions">
                    <button
                      type="button"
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
                      <span role="group" aria-label={`Löschen von «${list.name}» bestätigen`}>
                        <span>Wirklich löschen? Alle Einträge gehen verloren.</span>{" "}
                        <button type="button" disabled={pending} onClick={() => handleDelete(list)}>
                          Ja, löschen
                        </button>
                        <button type="button" onClick={() => setConfirmDeleteId(null)}>
                          Abbrechen
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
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
      )}

      <section aria-labelledby="neue-liste">
        <h2 id="neue-liste">Neue Liste</h2>
        <form className="inline-form" onSubmit={handleCreate} noValidate>
          <label htmlFor="new-watchlist-name">Name</label>
          <input
            id="new-watchlist-name"
            value={newName}
            maxLength={WATCHLIST_NAME_MAX_LENGTH}
            onChange={(event) => setNewName(event.target.value)}
          />
          <button type="submit" disabled={pending}>
            Liste anlegen
          </button>
        </form>
      </section>
    </div>
  );
}
