"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { tmdbImageUrl } from "@/lib/format";
import {
  fetchNowWatching,
  nowWatchingErrorMessage,
  type NowWatchingState,
  saveNowWatching,
} from "@/lib/now-watching";

import styles from "./NowWatchingPicker.module.css";

type LoadState =
  { kind: "loading" } | { kind: "error" } | { kind: "loaded"; data: NowWatchingState };

const NONE = "";

/**
 * Auswahl «Schaue ich gerade» auf /profil: Serien, die der User begonnen hat, als Poster-Radios.
 * Jede Änderung wird sofort gespeichert (PUT bzw. DELETE /api/me/now-watching).
 */
export function NowWatchingPicker() {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [selected, setSelected] = useState(NONE);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let active = true;
    void fetchNowWatching().then((result) => {
      if (!active) {
        return;
      }
      if (result.ok) {
        setState({ kind: "loaded", data: result.data });
        setSelected(result.data.nowWatching?.title.id ?? NONE);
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
    const result = await saveNowWatching(titleId === NONE ? null : titleId);
    setPending(false);
    if (!result.ok) {
      setSelected(previous);
      setError(nowWatchingErrorMessage(result.error));
      return;
    }
    const name =
      state.kind === "loaded"
        ? state.data.candidates.find((entry) => entry.id === titleId)?.name
        : undefined;
    setStatus(name ? `Gespeichert: Du schaust gerade ${name}.` : "Auswahl entfernt.");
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
        Sobald du eine Serie auf «Läuft» setzt oder Episoden als gesehen markierst, kannst du sie
        hier festlegen. <Link href="/watchlists">Zu den Watchlists</Link>
      </p>
    );
  }

  return (
    <div className={styles.picker}>
      <p className={`muted ${styles.hint}`}>
        Die Serie steht bei «Weiterschauen» zuoberst und erscheint in deinem Profil, wenn deine
        Statistiken sichtbar sind.
      </p>
      <fieldset className={styles.fieldset} disabled={pending} aria-busy={pending}>
        <legend className="visually-hidden">Serie, die du gerade schaust</legend>
        <ul className={styles.options}>
          {candidates.map((candidate) => {
            const poster = tmdbImageUrl(candidate.posterPath, "w185");
            return (
              <li key={candidate.id}>
                <label className={styles.option}>
                  <input
                    type="radio"
                    name="now-watching"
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
                </label>
              </li>
            );
          })}
          <li>
            <label className={`${styles.option} ${styles.none}`}>
              <input
                type="radio"
                name="now-watching"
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
