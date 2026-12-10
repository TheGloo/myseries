"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { formatDate, tmdbImageUrl } from "@/lib/format";
import { nowWatchingErrorMessage, saveNowWatching } from "@/lib/now-watching";
import { fetchUpNext, progressErrorMessage, setEpisodeWatched } from "@/lib/progress-client";
import { episodeCode, episodeLabel, readUpNextItems, type UpNextItem } from "@/lib/up-next";

import styles from "./ContinueWatching.module.css";
import { EpisodeProgress } from "./EpisodeProgress";

interface ContinueWatchingProps {
  initialItems: UpNextItem[];
}

/**
 * «Weiterschauen» auf der Startseite: je Serie die nächste Episode mit Fortschritt und einem
 * Button «Gesehen». Nach dem Markieren wird die Liste neu geladen, damit gleich die folgende
 * Episode erscheint (bzw. die Serie wegfällt, wenn sie aufgeholt ist). Serien ohne ausgestrahlte
 * nächste Episode zeigen den Termin der nächsten angekündigten Episode.
 */
export function ContinueWatching({ initialItems }: ContinueWatchingProps) {
  const [items, setItems] = useState(initialItems);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<{ titleId: string; message: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");

  async function markWatched(item: UpNextItem) {
    const episode = item.nextEpisode;
    if (!episode || pendingId) {
      return;
    }
    setPendingId(item.title.id);
    setError(null);
    const result = await setEpisodeWatched(episode.id, true);
    if (!result.ok) {
      setError({ titleId: item.title.id, message: progressErrorMessage(result.error) });
      setPendingId(null);
      return;
    }
    setAnnouncement(`${item.title.name}: ${episodeLabel(episode)} als gesehen markiert.`);
    const refreshed = await fetchUpNext();
    const next = refreshed.ok ? readUpNextItems(refreshed.data) : undefined;
    // Neu laden fehlgeschlagen: Die Serie bis zum nächsten Seitenaufruf ausblenden.
    setItems(next ?? ((current) => current.filter((entry) => entry.title.id !== item.title.id)));
    setPendingId(null);
  }

  /** «Schaue ich gerade» setzen bzw. aufheben; die Liste wird danach neu sortiert geladen. */
  async function togglePinned(item: UpNextItem) {
    if (pendingId) {
      return;
    }
    const pin = !item.isNowWatching;
    setPendingId(item.title.id);
    setError(null);
    const result = await saveNowWatching(pin ? item.title.id : null);
    if (!result.ok) {
      setError({ titleId: item.title.id, message: nowWatchingErrorMessage(result.error) });
      setPendingId(null);
      return;
    }
    setAnnouncement(
      pin
        ? `${item.title.name} ist jetzt «Schaue ich gerade».`
        : "Auswahl «Schaue ich gerade» entfernt.",
    );
    const refreshed = await fetchUpNext();
    const next = refreshed.ok ? readUpNextItems(refreshed.data) : undefined;
    setItems(
      next ??
        ((current) =>
          current.map((entry) => ({
            ...entry,
            isNowWatching: pin && entry.title.id === item.title.id,
          }))),
    );
    setPendingId(null);
  }

  return (
    <section aria-labelledby="continue-watching-title" className={styles.section}>
      <h2 id="continue-watching-title" className={styles.heading}>
        Weiterschauen
      </h2>
      <p role="status" className="visually-hidden">
        {announcement}
      </p>
      {items.length === 0 ? (
        <p className={`muted ${styles.empty}`}>Du bist bei allen Serien auf dem aktuellen Stand.</p>
      ) : (
        <ul className={styles.list}>
          {items.map((item) => {
            const href = `/titles/${item.title.id}`;
            const poster = tmdbImageUrl(item.title.posterPath, "w185");
            const episode = item.nextEpisode ?? item.upcomingEpisode;
            return (
              <li
                key={item.title.id}
                className={`${styles.card} ${item.isNowWatching ? styles.pinned : ""}`}
              >
                <Link href={href} className={styles.posterLink} tabIndex={-1} aria-hidden="true">
                  {poster ? (
                    <Image src={poster} alt="" width={72} height={108} className={styles.poster} />
                  ) : (
                    <span className={styles.placeholder} />
                  )}
                </Link>
                <div className={styles.body}>
                  {item.isNowWatching ? (
                    <span className={`badge badge-accent ${styles.pinnedBadge}`}>
                      Schaue ich gerade
                    </span>
                  ) : null}
                  <Link href={href} className={styles.name}>
                    {item.title.name}
                  </Link>
                  {item.nextEpisode && episode ? (
                    <p className={styles.episode}>
                      <span className="badge badge-primary" aria-hidden="true">
                        {episodeCode(episode)}
                      </span>
                      <span className="visually-hidden">{episodeLabel(episode)}: </span>
                      <span className={styles.episodeName}>{episode.name}</span>
                    </p>
                  ) : episode ? (
                    <p className={styles.episode}>
                      <span className={styles.upcoming}>
                        Neue Episode {episodeCode(episode)} am {formatDate(episode.airDate)}
                      </span>
                    </p>
                  ) : null}
                  <div className={styles.progress}>
                    <EpisodeProgress
                      watched={item.watchedCount}
                      total={item.airedCount}
                      name={item.title.name}
                    />
                  </div>
                  <div className={styles.actions}>
                    {item.nextEpisode ? (
                      <button
                        type="button"
                        className={`btn btn-primary ${styles.button}`}
                        aria-label={`Gesehen: ${item.title.name}, ${episodeLabel(item.nextEpisode)}`}
                        disabled={pendingId !== null}
                        aria-busy={pendingId === item.title.id}
                        onClick={() => void markWatched(item)}
                      >
                        {pendingId === item.title.id ? "Wird gespeichert …" : "Gesehen"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={`btn btn-secondary ${styles.button} ${styles.pinButton}`}
                      aria-pressed={item.isNowWatching === true}
                      aria-label={`${item.title.name} als «Schaue ich gerade» festlegen`}
                      title={
                        item.isNowWatching
                          ? "Auswahl aufheben"
                          : "Als «Schaue ich gerade» festlegen"
                      }
                      disabled={pendingId !== null}
                      onClick={() => void togglePinned(item)}
                    >
                      <span aria-hidden="true">{item.isNowWatching ? "★" : "☆"}</span>
                    </button>
                  </div>
                  {error?.titleId === item.title.id ? (
                    <p role="alert" className={styles.error}>
                      {error.message}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
