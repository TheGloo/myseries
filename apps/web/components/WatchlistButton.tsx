"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useState } from "react";

import { loginUrlFor } from "@/lib/auth";
import { notifyProgressChanged } from "@/lib/progress-events";
import { notifyWatchlistChanged } from "@/lib/watchlist-events";
import { addWatchlistItem, fetchMemberships, fetchWatchlists } from "@/lib/watchlist-client";
import {
  isWatchStatus,
  WATCH_STATUS_LABELS,
  WATCH_STATUS_OPTIONS,
  type Watchlist,
  watchlistErrorMessage,
  watchlistHref,
  type WatchlistMembership,
  type WatchStatus,
} from "@/lib/watchlists";

import styles from "./WatchlistButton.module.css";

interface WatchlistButtonProps {
  /** Öffentliche Titel-ID, z. B. `movie-603`. */
  titlePublicId: string;
  loggedIn: boolean;
}

type LoadState = "loading" | "ready" | "error" | "unauthenticated";

/**
 * «Zur Watchlist» auf der Titel-Detailseite: Liste (Standard vorausgewählt) und Status wählen,
 * bestehende Mitgliedschaften anzeigen. Ohne Login nur ein Link zum Login.
 */
export function WatchlistButton({ titlePublicId, loggedIn }: WatchlistButtonProps) {
  const [state, setState] = useState<LoadState>(loggedIn ? "loading" : "unauthenticated");
  const [lists, setLists] = useState<Watchlist[]>([]);
  const [memberships, setMemberships] = useState<WatchlistMembership[]>([]);
  const [listId, setListId] = useState("");
  const [status, setStatus] = useState<WatchStatus>("PLANNED");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!loggedIn) {
      return;
    }
    let cancelled = false;
    void Promise.all([fetchWatchlists(), fetchMemberships(titlePublicId)]).then(
      ([listResult, membershipResult]) => {
        if (cancelled) {
          return;
        }
        if (
          (!listResult.ok && listResult.error.status === 401) ||
          (!membershipResult.ok && membershipResult.error.status === 401)
        ) {
          setState("unauthenticated");
          return;
        }
        if (!listResult.ok || !membershipResult.ok) {
          setState("error");
          return;
        }
        const loaded = listResult.data.watchlists;
        setLists(loaded);
        setMemberships(membershipResult.data.memberships);
        setListId((loaded.find((list) => list.isDefault) ?? loaded[0])?.id ?? "");
        setState("ready");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loggedIn, titlePublicId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const list = lists.find((entry) => entry.id === listId);
    if (!list) {
      setError("Bitte wähle eine Liste aus.");
      return;
    }
    setPending(true);
    const result = await addWatchlistItem(list.id, titlePublicId, status);
    setPending(false);
    if (!result.ok) {
      if (result.error.status === 401) {
        setState("unauthenticated");
        return;
      }
      setError(watchlistErrorMessage(result.error));
      return;
    }
    const item = result.data.item;
    setMemberships((current) => [
      ...current,
      {
        watchlistId: list.id,
        watchlistName: list.name,
        isDefault: list.isDefault,
        itemId: item.id,
        status: item.status,
      },
    ]);
    setNotice(`Zu «${list.name}» hinzugefügt.`);
    notifyWatchlistChanged(titlePublicId);
    // Serie als gesehen: Die API hat die ausgestrahlten Episoden abgehakt (MYS-73).
    if (item.status === "WATCHED" && titlePublicId.startsWith("tv-")) {
      notifyProgressChanged(titlePublicId);
    }
  }

  return (
    <section aria-labelledby="watchlist-heading" className={styles.panel}>
      <div className={styles.header}>
        <h2 id="watchlist-heading" className={styles.heading}>
          Watchlist
        </h2>
        {state === "ready" && memberships.length > 0 ? (
          <span className="badge badge-accent">In deiner Watchlist</span>
        ) : null}
      </div>
      {state === "unauthenticated" ? (
        <p className={styles.text}>
          <Link href={loginUrlFor(`/titles/${titlePublicId}`)}>Melde dich an</Link>, um diesen Titel
          zu einer Watchlist hinzuzufügen.
        </p>
      ) : state === "loading" ? (
        <p role="status" className={styles.loading}>
          Watchlists werden geladen …
        </p>
      ) : state === "error" ? (
        <p role="alert" className={`error ${styles.text}`}>
          Deine Watchlists konnten nicht geladen werden. Bitte versuche es später erneut.
        </p>
      ) : (
        <>
          {memberships.length > 0 ? (
            <ul aria-label="Bereits in deinen Listen" className={styles.memberships}>
              {memberships.map((membership) => (
                <li key={membership.itemId}>
                  In{" "}
                  <Link href={watchlistHref(membership.watchlistId)}>
                    {membership.watchlistName}
                  </Link>{" "}
                  ({WATCH_STATUS_LABELS[membership.status]})
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.text}>Dieser Titel ist noch in keiner deiner Listen.</p>
          )}
          {error ? (
            <p role="alert" className={`error ${styles.text}`}>
              {error}
            </p>
          ) : null}
          {notice ? (
            <p role="status" className={`notice ${styles.text}`}>
              {notice}
            </p>
          ) : null}
          <form className={styles.form} onSubmit={handleSubmit} noValidate>
            <div className={`form-field ${styles.field}`}>
              <label htmlFor="watchlist-target">Liste</label>
              <select
                id="watchlist-target"
                value={listId}
                onChange={(event) => setListId(event.target.value)}
              >
                {lists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                    {list.isDefault ? " (Standard)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className={`form-field ${styles.field}`}>
              <label htmlFor="watchlist-status">Status</label>
              <select
                id="watchlist-status"
                value={status}
                onChange={(event) => {
                  const next = event.target.value;
                  if (isWatchStatus(next)) {
                    setStatus(next);
                  }
                }}
              >
                {WATCH_STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className={`btn btn-primary ${styles.submit}`}
              disabled={pending || lists.length === 0}
              aria-busy={pending || undefined}
            >
              Zur Watchlist
            </button>
          </form>
        </>
      )}
    </section>
  );
}
