"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import {
  fetchUserWatchlist,
  profileHref,
  type SharedWatchlistDetail,
  sharedWatchlistHref,
} from "@/lib/users";
import type { StatusFilter } from "@/lib/watchlists";

import { ProfileNotFound } from "./ProfileNotFound";
import styles from "./SharedWatchlist.module.css";
import { watchlistGridItem } from "./watchlist-grid-item";
import { WatchlistEmptyState } from "./WatchlistEmptyState";
import { WatchlistGroups } from "./WatchlistGroups";
import { WatchlistStatusFilter } from "./WatchlistStatusFilter";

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
    <div className={styles.shared}>
      <p className={styles.back}>
        <Link href={profileHref(username)}>Zurück zum Profil von @{username}</Link>
      </p>
      <h1 className={styles.heading}>{watchlist.name}</h1>
      <p className={styles.owner}>
        <span className={styles.readonly}>Nur lesen</span>
        <span>
          Watchlist von <Link href={profileHref(username)}>@{username}</Link> ·{" "}
          {watchlist.itemCount === 1 ? "1 Eintrag" : `${watchlist.itemCount} Einträge`}
        </span>
      </p>

      <WatchlistStatusFilter
        active={filter}
        hrefFor={(value) => sharedWatchlistHref(username, watchlist.id, value)}
      />

      {items.length === 0 ? (
        filter === "all" ? (
          <WatchlistEmptyState title="Diese Liste ist leer.">
            @{username} hat noch keine Titel in diese Liste aufgenommen.
          </WatchlistEmptyState>
        ) : (
          <WatchlistEmptyState
            title="Keine Einträge mit diesem Status."
            action={
              <Link
                href={sharedWatchlistHref(username, watchlist.id)}
                className="btn btn-secondary"
              >
                Filter zurücksetzen
              </Link>
            }
          />
        )
      ) : (
        <WatchlistGroups
          items={items}
          filter={filter}
          hrefFor={(value) => sharedWatchlistHref(username, watchlist.id, value)}
          toGridItem={(item) => watchlistGridItem(item)}
        />
      )}
    </div>
  );
}
