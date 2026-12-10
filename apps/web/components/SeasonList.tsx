"use client";

import { useEffect, useState } from "react";

import type { Season } from "@/lib/api";
import type { AuthResult } from "@/lib/auth-client";
import { formatDate, formatRuntime } from "@/lib/format";
import {
  fetchTitleProgress,
  progressErrorMessage,
  setEpisodeWatched,
  setSeasonWatched,
} from "@/lib/progress-client";
import { onProgressChanged } from "@/lib/progress-events";
import { notifyWatchlistChanged } from "@/lib/watchlist-events";

import styles from "./SeasonList.module.css";

interface SeasonListProps {
  /** Öffentliche Titel-ID der Serie, z. B. `tv-1399`. */
  titlePublicId: string;
  seasons: Season[];
  loggedIn: boolean;
}

/** `anonymous`: kein Fortschritt (nicht eingeloggt oder Sitzung abgelaufen). */
type LoadState = "anonymous" | "loading" | "ready" | "error";

/** Kopie von `set`, in der alle `ids` enthalten (`value`) bzw. entfernt sind. */
function withIds(set: ReadonlySet<string>, ids: string[], value: boolean): Set<string> {
  const next = new Set(set);
  for (const id of ids) {
    if (value) {
      next.add(id);
    } else {
      next.delete(id);
    }
  }
  return next;
}

/**
 * Staffeln mit Episoden einer Serie. Eingeloggt zusätzlich der Episodenfortschritt: Checkbox pro
 * Episode, «Staffel gesehen» bzw. «Staffel zurücksetzen» pro Staffel und Anzeige x/y gesehen.
 * Änderungen werden optimistisch angezeigt und bei einem Fehler zurückgesetzt.
 */
export function SeasonList({ titlePublicId, seasons, loggedIn }: SeasonListProps) {
  const [state, setState] = useState<LoadState>(loggedIn ? "loading" : "anonymous");
  const [watched, setWatched] = useState<ReadonlySet<string>>(() => new Set());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  /** Erhöht sich, wenn der Fortschritt serverseitig geändert wurde (z. B. Serie «Gesehen»). */
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!loggedIn) {
      return;
    }
    return onProgressChanged(titlePublicId, () => setReloadKey((key) => key + 1));
  }, [loggedIn, titlePublicId]);

  useEffect(() => {
    if (!loggedIn) {
      return;
    }
    let cancelled = false;
    void fetchTitleProgress(titlePublicId).then((result) => {
      if (cancelled) {
        return;
      }
      if (!result.ok) {
        setState(result.error.status === 401 ? "anonymous" : "error");
        return;
      }
      setWatched(new Set(result.data.watchedEpisodeIds));
      setState("ready");
    });
    return () => {
      cancelled = true;
    };
  }, [loggedIn, titlePublicId, reloadKey]);

  /** Setzt `ids` optimistisch auf `value`, führt `request` aus und setzt bei Fehler zurück. */
  async function change(
    ids: string[],
    value: boolean,
    request: () => Promise<AuthResult<undefined>>,
  ) {
    const previous = ids.map((id) => [id, watched.has(id)] as const);
    setError(null);
    setWatched((current) => withIds(current, ids, value));
    setPending((current) => withIds(current, ids, true));
    const result = await request();
    setPending((current) => withIds(current, ids, false));
    if (!result.ok) {
      setWatched((current) => {
        const next = new Set(current);
        for (const [id, was] of previous) {
          if (was) {
            next.add(id);
          } else {
            next.delete(id);
          }
        }
        return next;
      });
      setError(progressErrorMessage(result.error));
      return;
    }
    // Erste gesehene Episode: «Deine Bewertung» wird möglich.
    if (value) {
      notifyWatchlistChanged(titlePublicId);
    }
  }

  const showProgress = state === "ready";

  return (
    <section aria-labelledby="seasons-heading" className={styles.seasons}>
      <h2 id="seasons-heading">Staffeln</h2>
      {state === "loading" ? <p role="status">Fortschritt wird geladen …</p> : null}
      {state === "error" ? (
        <p role="alert" className="error">
          Dein Fortschritt konnte nicht geladen werden. Bitte versuche es später erneut.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
      {seasons.length === 0 ? (
        <p>Keine Staffeln vorhanden.</p>
      ) : (
        seasons.map((season) => {
          const episodeIds = season.episodes.map((episode) => episode.id);
          const watchedCount = episodeIds.filter((id) => watched.has(id)).length;
          const allWatched = episodeIds.length > 0 && watchedCount === episodeIds.length;
          const seasonPending = episodeIds.some((id) => pending.has(id));
          return (
            <details key={season.seasonNumber} className={styles.season}>
              <summary className={styles.summary}>
                <span className={styles.heading}>
                  <span className={styles.name}>{season.name}</span>{" "}
                  <span className={styles.count}>
                    ({season.episodeCount} {season.episodeCount === 1 ? "Episode" : "Episoden"})
                  </span>
                  {showProgress ? (
                    <span className={styles.progressText}>
                      {" "}
                      – {watchedCount}/{episodeIds.length} gesehen
                    </span>
                  ) : null}
                </span>
                {showProgress && episodeIds.length > 0 ? (
                  <progress
                    className={styles.progress}
                    value={watchedCount}
                    max={episodeIds.length}
                    aria-label={`Fortschritt ${season.name}`}
                    aria-valuetext={`${watchedCount} von ${episodeIds.length} Episoden gesehen`}
                  />
                ) : null}
              </summary>
              <div className={styles.body}>
                {season.episodes.length === 0 ? (
                  <p className={styles.empty}>Keine Episoden vorhanden.</p>
                ) : (
                  <>
                    {showProgress ? (
                      <p className={styles.actions}>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={seasonPending}
                          onClick={() =>
                            void change(episodeIds, !allWatched, () =>
                              setSeasonWatched(titlePublicId, season.seasonNumber, !allWatched),
                            )
                          }
                        >
                          {allWatched ? "Staffel zurücksetzen" : "Staffel gesehen"}
                          <span className="visually-hidden"> ({season.name})</span>
                        </button>
                      </p>
                    ) : null}
                    <ol className={styles.episodes} aria-label={`Episoden ${season.name}`}>
                      {season.episodes.map((episode) => {
                        const isWatched = watched.has(episode.id);
                        // Barrierefreier Name bleibt «Episode 1: Titel», sichtbar nur «1 Titel».
                        const label = (
                          <>
                            <span className="visually-hidden">
                              Episode {episode.episodeNumber}: {episode.name}
                            </span>
                            <span className={styles.number} aria-hidden="true">
                              {episode.episodeNumber}
                            </span>
                            <span className={styles.title} aria-hidden="true">
                              {episode.name}
                            </span>
                          </>
                        );
                        return (
                          <li key={episode.episodeNumber} className={styles.episode}>
                            {showProgress ? (
                              <label className={styles.toggle}>
                                <input
                                  type="checkbox"
                                  className={styles.checkbox}
                                  checked={isWatched}
                                  disabled={pending.has(episode.id)}
                                  onChange={() =>
                                    void change([episode.id], !isWatched, () =>
                                      setEpisodeWatched(episode.id, !isWatched),
                                    )
                                  }
                                />
                                {label}
                              </label>
                            ) : (
                              <span className={styles.toggle}>{label}</span>
                            )}
                            <span className={styles.meta}>
                              <span>
                                <span className="visually-hidden">Ausstrahlung: </span>
                                {formatDate(episode.airDate) ?? "–"}
                              </span>
                              <span>
                                <span className="visually-hidden">Laufzeit: </span>
                                {formatRuntime(episode.runtime) ?? "–"}
                              </span>
                            </span>
                          </li>
                        );
                      })}
                    </ol>
                  </>
                )}
              </div>
            </details>
          );
        })
      )}
    </section>
  );
}
