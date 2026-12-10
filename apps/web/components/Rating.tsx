"use client";

import { MAX_SCORE, scoreLabel } from "@/lib/ratings";

import styles from "./Rating.module.css";

const STEPS = Array.from({ length: MAX_SCORE }, (_, index) => index + 1);

function StarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={styles.icon}>
      <path d="M12 2.8l2.84 5.75 6.35.92-4.6 4.48 1.09 6.33L12 17.29l-5.68 2.99 1.09-6.33-4.6-4.48 6.35-.92z" />
    </svg>
  );
}

interface ScoreBadgeProps {
  score: number;
  size?: "sm" | "md";
}

/** Punktzahl zur Anzeige («★ 8/10»); der Screenreader liest «8 von 10 Punkten». */
export function ScoreBadge({ score, size = "sm" }: ScoreBadgeProps) {
  return (
    <span role="img" aria-label={scoreLabel(score)} className={`${styles.badge} ${styles[size]}`}>
      <StarIcon />
      <span className={styles.value}>{score}</span>
      <span className={styles.max}>/{MAX_SCORE}</span>
    </span>
  );
}

interface ScorePickerProps {
  /** Aktuelle Punkte, `null` ohne Bewertung. */
  value: number | null;
  /** Neue Punkte; ein Klick auf die gewählte Zahl entfernt die Bewertung (`null`). */
  onChange: (score: number | null) => void;
  /** Beschriftung der Gruppe, z. B. «Bewertung für Dune». */
  label: string;
  busy?: boolean;
}

/**
 * Bewerten von 1 bis 10: eine Leiste aus zehn Zahlen-Buttons (aria-pressed auf der gewählten
 * Zahl); alle Zahlen bis zur gewählten sind gefüllt. Ein zweiter Klick entfernt die Bewertung.
 */
export function ScorePicker({ value, onChange, label, busy = false }: ScorePickerProps) {
  return (
    <div role="group" aria-label={label} aria-busy={busy || undefined} className={styles.picker}>
      {STEPS.map((step) => (
        <button
          key={step}
          type="button"
          className={
            value !== null && step <= value ? `${styles.step} ${styles.filled}` : styles.step
          }
          aria-pressed={value === step}
          aria-label={value === step ? `${scoreLabel(step)} (entfernen)` : scoreLabel(step)}
          disabled={busy}
          onClick={() => onChange(value === step ? null : step)}
        >
          {step}
        </button>
      ))}
    </div>
  );
}

interface ScoreSelectProps {
  value: number | null;
  onChange: (score: number | null) => void;
  label: string;
  busy?: boolean;
}

/** Kompakte Auswahl 1–10 (natives Select) für enge Stellen wie das Poster-Raster. */
export function ScoreSelect({ value, onChange, label, busy = false }: ScoreSelectProps) {
  return (
    <label className={value === null ? styles.select : `${styles.select} ${styles.selectSet}`}>
      <StarIcon />
      <select
        aria-label={label}
        value={value ?? ""}
        disabled={busy}
        onChange={(event) => {
          const next = Number(event.target.value);
          onChange(event.target.value === "" ? null : next);
        }}
      >
        <option value="">{value === null ? "Bewerten" : "Entfernen"}</option>
        {STEPS.map((step) => (
          <option key={step} value={step}>
            {step}/{MAX_SCORE}
          </option>
        ))}
      </select>
    </label>
  );
}
