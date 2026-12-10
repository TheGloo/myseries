"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { tmdbImageUrl } from "@/lib/format";
import { type FriendNowWatching, fetchFriendsNowWatching } from "@/lib/now-watching";
import { episodeCode, episodeLabel } from "@/lib/up-next";
import { profileHref } from "@/lib/users";

import { Avatar } from "./Avatar";
import styles from "./FriendsWatching.module.css";

interface FriendsWatchingProps {
  /** Ohne Einträge (oder bei einem Fehler) nichts anzeigen statt eines Hinweises. */
  hideWhenEmpty?: boolean;
}

type LoadState =
  { kind: "loading" } | { kind: "error" } | { kind: "loaded"; friends: FriendNowWatching[] };

/** Stand eines Freundes in Worten, z. B. «bei S2 · E4» oder «auf dem aktuellen Stand». */
function progressText(entry: FriendNowWatching): { short: string; label: string } {
  const { nextEpisode, upcomingEpisode } = entry.nowWatching;
  if (nextEpisode) {
    return { short: `bei ${episodeCode(nextEpisode)}`, label: `bei ${episodeLabel(nextEpisode)}` };
  }
  if (upcomingEpisode) {
    return { short: "wartet auf neue Folgen", label: "wartet auf neue Folgen" };
  }
  return { short: "auf dem aktuellen Stand", label: "auf dem aktuellen Stand" };
}

/**
 * «Freunde schauen gerade»: eine Reihe Karten mit der Serie, die jeder Freund als «Schaue ich
 * gerade» gewählt hat (nur Freunde mit Stats-Freigabe, siehe GET /friends/now-watching).
 */
export function FriendsWatching({ hideWhenEmpty = false }: FriendsWatchingProps) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    let active = true;
    void fetchFriendsNowWatching().then((result) => {
      if (active) {
        setState(result.ok ? { kind: "loaded", friends: result.data } : { kind: "error" });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  if (hideWhenEmpty && (state.kind !== "loaded" || state.friends.length === 0)) {
    return null;
  }

  return (
    <section aria-labelledby="freunde-schauen-gerade" className={styles.section}>
      <h2 id="freunde-schauen-gerade" className={styles.heading}>
        Freunde schauen gerade
      </h2>
      {state.kind === "loading" ? (
        <p className="muted">Wird geladen …</p>
      ) : state.kind === "error" ? (
        <p role="alert" className="error">
          Konnte gerade nicht geladen werden. Bitte versuche es später erneut.
        </p>
      ) : state.friends.length === 0 ? (
        <p className={`muted ${styles.empty}`}>
          Noch niemand aus deinem Freundeskreis hat eine Serie als «Schaue ich gerade» festgelegt.
          Deine eigene legst du im <Link href="/profil#schaue-ich-gerade">Profil</Link> fest.
        </p>
      ) : (
        <ul className={styles.list}>
          {state.friends.map((entry) => {
            const { title } = entry.nowWatching;
            const poster = tmdbImageUrl(title.posterPath, "w185");
            const progress = progressText(entry);
            return (
              <li key={entry.user.id} className={styles.card}>
                <Link
                  href={`/titles/${encodeURIComponent(title.id)}`}
                  className={styles.posterLink}
                  tabIndex={-1}
                  aria-hidden="true"
                >
                  {poster ? (
                    <Image src={poster} alt="" width={92} height={138} className={styles.poster} />
                  ) : (
                    <span className={styles.placeholder} />
                  )}
                </Link>
                <div className={styles.body}>
                  <Link href={profileHref(entry.user.username)} className={styles.friend}>
                    <Avatar
                      name={entry.user.displayName}
                      username={entry.user.username}
                      src={entry.user.avatarUrl}
                      size="sm"
                      decorative
                    />
                    <span className={styles.friendName}>{entry.user.displayName}</span>
                  </Link>
                  <Link href={`/titles/${encodeURIComponent(title.id)}`} className={styles.title}>
                    {title.name}
                  </Link>
                  <span className={styles.progress}>
                    <span aria-hidden="true">{progress.short}</span>
                    <span className="visually-hidden">{progress.label}</span>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
