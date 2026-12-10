"use client";

import { useEffect, useState } from "react";

import { onProgressChanged } from "@/lib/progress-events";
import {
  fetchRating,
  MAX_SCORE,
  ratingErrorMessage,
  type RatingState,
  saveRating,
  SCORE_HINTS,
} from "@/lib/ratings";
import { onWatchlistChanged } from "@/lib/watchlist-events";

import { ScorePicker } from "./Rating";
import styles from "./TitleRating.module.css";

interface TitleRatingProps {
  /** Öffentliche Titel-ID, z. B. `movie-603`. */
  titlePublicId: string;
  name: string;
}

/**
 * «Deine Bewertung» auf der Titelseite (nur eingeloggt): 1 bis 10 Punkte, sobald der Titel
 * gesehen ist oder läuft. Freunde sehen die Bewertung wie die Watchlists.
 */
export function TitleRating({ titlePublicId, name }: TitleRatingProps) {
  const [state, setState] = useState<RatingState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    void fetchRating(titlePublicId).then((result) => {
      if (active && result.ok) {
        setState(result.data);
      }
    });
    return () => {
      active = false;
    };
  }, [titlePublicId, reload]);

  // Neu als gesehen markiert (Watchlist oder Episoden): Bewerten wird möglich.
  useEffect(() => {
    const refresh = () => setReload((n) => n + 1);
    const offProgress = onProgressChanged(titlePublicId, refresh);
    const offWatchlist = onWatchlistChanged(titlePublicId, refresh);
    return () => {
      offProgress();
      offWatchlist();
    };
  }, [titlePublicId]);

  if (!state || (!state.canRate && !state.rating)) {
    return null;
  }

  const score = state.rating?.score ?? null;

  async function change(next: number | null) {
    setError(null);
    setBusy(true);
    const previous = state;
    setState((current) =>
      current
        ? { ...current, rating: next === null ? null : { score: next, ratedAt: "" } }
        : current,
    );
    const result = await saveRating(titlePublicId, next);
    setBusy(false);
    if (!result.ok) {
      setState(previous);
      setError(ratingErrorMessage(result.error));
    }
  }

  return (
    <section aria-labelledby="titel-bewertung" className={styles.panel}>
      <h2 id="titel-bewertung" className={styles.heading}>
        Deine Bewertung
      </h2>
      <div className={styles.row}>
        <span className={styles.hint} aria-live="polite">
          {score ? (
            <>
              <strong className={styles.score}>
                {score}/{MAX_SCORE}
              </strong>{" "}
              {SCORE_HINTS[score]}
            </>
          ) : (
            "Noch nicht bewertet"
          )}
        </span>
        <ScorePicker
          value={score}
          onChange={(next) => void change(next)}
          label={`Bewertung für ${name}`}
          busy={busy}
        />
      </div>
      {error ? (
        <p role="alert" className={`error ${styles.text}`}>
          {error}
        </p>
      ) : (
        <p className={styles.text}>
          {score
            ? "Freunde, die deine Watchlists sehen dürfen, sehen auch deine Bewertung."
            : "Tippe auf eine Zahl von 1 bis 10. Ein zweiter Tipp auf dieselbe Zahl entfernt die Bewertung."}
        </p>
      )}
    </section>
  );
}
