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
  }, [loggedIn, titlePublicId]);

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
    }
  }

  const showProgress = state === "ready";

  return (
    <section aria-labelledby="seasons-heading" className="seasons">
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
            <details key={season.seasonNumber} className="season">
              <summary>
                {season.name} ({season.episodeCount}{" "}
                {season.episodeCount === 1 ? "Episode" : "Episoden"})
                {showProgress ? (
                  <span className="season-progress">
                    {" "}
                    – {watchedCount}/{episodeIds.length} gesehen
                  </span>
                ) : null}
              </summary>
              {season.episodes.length === 0 ? (
                <p>Keine Episoden vorhanden.</p>
              ) : (
                <>
                  {showProgress ? (
                    <p className="season-actions">
                      <button
                        type="button"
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
                  <table>
                    <thead>
                      <tr>
                        {showProgress ? <th scope="col">Gesehen</th> : null}
                        <th scope="col">Nr.</th>
                        <th scope="col">Titel</th>
                        <th scope="col">Ausstrahlung</th>
                        <th scope="col">Laufzeit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {season.episodes.map((episode) => {
                        const inputId = `episode-progress-${episode.id}`;
                        const isWatched = watched.has(episode.id);
                        return (
                          <tr key={episode.episodeNumber}>
                            {showProgress ? (
                              <td>
                                <input
                                  type="checkbox"
                                  id={inputId}
                                  checked={isWatched}
                                  disabled={pending.has(episode.id)}
                                  onChange={() =>
                                    void change([episode.id], !isWatched, () =>
                                      setEpisodeWatched(episode.id, !isWatched),
                                    )
                                  }
                                />
                                <label htmlFor={inputId} className="visually-hidden">
                                  Episode {episode.episodeNumber}: {episode.name}
                                </label>
                              </td>
                            ) : null}
                            <td>{episode.episodeNumber}</td>
                            <td>{episode.name}</td>
                            <td>{formatDate(episode.airDate) ?? "–"}</td>
                            <td>{formatRuntime(episode.runtime) ?? "–"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              )}
            </details>
          );
        })
      )}
    </section>
  );
}
