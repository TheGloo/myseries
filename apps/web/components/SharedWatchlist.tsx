"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { releaseYear } from "@/lib/format";
import {
  fetchUserWatchlist,
  profileHref,
  type SharedWatchlistDetail,
  sharedWatchlistHref,
} from "@/lib/users";
import {
  STATUS_FILTERS,
  type StatusFilter,
  titleHref,
  WATCH_STATUS_LABELS,
} from "@/lib/watchlists";

import { Poster } from "./Poster";
import { ProfileNotFound } from "./ProfileNotFound";

interface SharedWatchlistProps {
  /** Besitzer der Liste (aus der URL). */
  username: string;
  /** Listen-ID (aus der URL). */
  id: string;
  filter: StatusFilter;
}

type LoadState =
  | { kind: "loading" }
  | { kind: "not-found" }
  | { kind: "error" }
  | { kind: "loaded"; detail: SharedWatchlistDetail };

/**
 * Read-only Ansicht einer freigegebenen Watchlist eines anderen Users: Statusfilter als Links,
 * Einträge mit Poster und Link zur Titel-Detailseite. Keine Bearbeitungsaktionen.
 */
export function SharedWatchlist({ username, id, filter }: SharedWatchlistProps) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    // Bei Filterwechsel wird die Komponente über `key` neu montiert (siehe Route).
    let active = true;
    void fetchUserWatchlist(username, id, filter).then((result) => {
      if (!active) {
        return;
      }
      if (result.ok) {
        setState({ kind: "loaded", detail: result.data });
        return;
      }
      // 404 und 403 gleich behandeln: keine Unterscheidung «existiert, aber nicht freigegeben».
      const { status } = result.error;
      setState(
        status === 404 || status === 403 || status === 400
          ? { kind: "not-found" }
          : { kind: "error" },
      );
    });
    return () => {
      active = false;
    };
  }, [username, id, filter]);

  if (state.kind === "loading") {
    return <p>Wird geladen …</p>;
  }
  if (state.kind === "not-found") {
    return <ProfileNotFound />;
  }
  if (state.kind === "error") {
    return (
      <>
        <h1>Watchlist nicht verfügbar</h1>
        <p role="alert" className="error">
          Die Liste konnte gerade nicht geladen werden. Bitte versuche es später erneut.
        </p>
      </>
    );
  }

  const { watchlist, items } = state.detail;
  return (
    <>
      <p>
        <Link href={profileHref(username)}>Zurück zum Profil von @{username}</Link>
      </p>
      <h1>{watchlist.name}</h1>
      <p className="muted">
        Watchlist von @{username} ·{" "}
        {watchlist.itemCount === 1 ? "1 Eintrag" : `${watchlist.itemCount} Einträge`}
      </p>

      <nav aria-label="Statusfilter" className="status-filter">
        {STATUS_FILTERS.map((option) => (
          <Link
            key={option.value}
            href={sharedWatchlistHref(username, watchlist.id, option.value)}
            aria-current={option.value === filter ? "page" : undefined}
          >
            {option.label}
          </Link>
        ))}
      </nav>

      {items.length === 0 ? (
        <p>{filter === "all" ? "Diese Liste ist leer." : "Keine Einträge mit diesem Status."}</p>
      ) : (
        <ul className="watchlist-items" aria-label="Einträge">
          {items.map((item) => {
            const year = releaseYear(item.title.releaseDate);
            return (
              <li key={item.id} className="watchlist-item">
                <Poster path={item.title.posterPath} name={item.title.name} width={92} />
                <div className="watchlist-item-body">
                  <p className="watchlist-item-name">
                    <Link href={titleHref(item.title)}>{item.title.name}</Link>
                    {year ? <span className="search-result-year"> ({year})</span> : null}
                  </p>
                  <p className="muted">{WATCH_STATUS_LABELS[item.status] ?? item.status}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
