"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useState } from "react";

import {
  type FavoriteState,
  favoriteErrorMessage,
  fetchFavorite,
  saveFavorite,
} from "@/lib/favorite";
import { tmdbImageUrl } from "@/lib/format";

import styles from "./NowWatchingPicker.module.css";

type LoadState = { kind: "loading" } | { kind: "error" } | { kind: "loaded"; data: FavoriteState };

const NONE = "";
/** Ab so vielen Serien erscheint ein Filterfeld. */
export const FAVORITE_FILTER_THRESHOLD = 12;

/**
 * Auswahl der Lieblingsserie auf /profil: Serien aus den Watchlists als Poster-Radios (bewertete
 * zuerst). Jede Änderung wird sofort gespeichert (PUT bzw. DELETE /api/me/favorite-series).
 */
export function FavoriteSeriesPicker() {
  const filterId = useId();
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [selected, setSelected] = useState(NONE);
  const [filter, setFilter] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let active = true;
    void fetchFavorite().then((result) => {
      if (!active) {
        return;
      }
      if (result.ok) {
        setState({ kind: "loaded", data: result.data });
        setSelected(result.data.favorite?.id ?? NONE);
      } else {
        setState({ kind: "error" });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  async function choose(titleId: string) {
    if (pending || titleId === selected) {
      return;
    }
    const previous = selected;
    setSelected(titleId);
    setPending(true);
    setError(null);
    setStatus("");
    const result = await saveFavorite(titleId === NONE ? null : titleId);
    setPending(false);
    if (!result.ok) {
      setSelected(previous);
      setError(favoriteErrorMessage(result.error));
      return;
    }
    const name =
      state.kind === "loaded"
        ? state.data.candidates.find((entry) => entry.id === titleId)?.name
        : undefined;
    setStatus(name ? `Gespeichert: ${name} ist deine Lieblingsserie.` : "Lieblingsserie entfernt.");
  }

  if (state.kind === "loading") {
    return <p className="muted">Wird geladen …</p>;
  }
  if (state.kind === "error") {
    return (
      <p role="alert" className="error">
        Deine Serien konnten nicht geladen werden. Bitte versuche es später erneut.
      </p>
    );
  }

  const { candidates } = state.data;
  if (candidates.length === 0) {
    return (
      <p className="muted">
        Füge eine Serie zu einer Watchlist hinzu, dann kannst du sie hier als Lieblingsserie
        festlegen. <Link href="/">Serie suchen</Link>
      </p>
    );
  }

  const query = filter.trim().toLocaleLowerCase("de");
  const visible = query
    ? candidates.filter(
        (entry) => entry.id === selected || entry.name.toLocaleLowerCase("de").includes(query),
      )
    : candidates;

  return (
    <div className={styles.picker}>
      <p className={`muted ${styles.hint}`}>
        Erscheint gross in deinem Profil, für alle, die dein Profil sehen dürfen. Bewertete Serien
        stehen vorne.
      </p>
      {candidates.length > FAVORITE_FILTER_THRESHOLD ? (
        <div className={styles.filter}>
          <label htmlFor={filterId}>Serien filtern</label>
          <input
            id={filterId}
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Name der Serie"
            autoComplete="off"
          />
        </div>
      ) : null}
      <fieldset className={styles.fieldset} disabled={pending} aria-busy={pending}>
        <legend className="visually-hidden">Deine Lieblingsserie</legend>
        <ul className={styles.options}>
          {visible.map((candidate) => {
            const poster = tmdbImageUrl(candidate.posterPath, "w185");
            return (
              <li key={candidate.id}>
                <label className={styles.option}>
                  <input
                    type="radio"
                    name="favorite-series"
                    value={candidate.id}
                    checked={selected === candidate.id}
                    onChange={() => void choose(candidate.id)}
                    className={styles.radio}
                  />
                  {poster ? (
                    <Image src={poster} alt="" width={92} height={138} className={styles.poster} />
                  ) : (
                    <span className={styles.placeholder} aria-hidden="true" />
                  )}
                  <span className={styles.name}>{candidate.name}</span>
                  {candidate.score !== null ? (
                    <>
                      <span className={styles.score} aria-hidden="true">
                        {candidate.score}/10
                      </span>
                      <span className="visually-hidden">, {candidate.score} von 10 Punkten</span>
                    </>
                  ) : null}
                </label>
              </li>
            );
          })}
          <li>
            <label className={`${styles.option} ${styles.none}`}>
              <input
                type="radio"
                name="favorite-series"
                value={NONE}
                checked={selected === NONE}
                onChange={() => void choose(NONE)}
                className={styles.radio}
              />
              <span className={styles.placeholder} aria-hidden="true">
                –
              </span>
              <span className={styles.name}>Keine Angabe</span>
            </label>
          </li>
        </ul>
      </fieldset>
      <p role="status" className={styles.status}>
        {status}
      </p>
      {error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
