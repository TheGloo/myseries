"use client";

import { useState } from "react";

import { MAX_STARS, starsLabel } from "@/lib/ratings";

import styles from "./StarRating.module.css";

const STEPS = Array.from({ length: MAX_STARS }, (_, index) => index + 1);

function Star({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={filled ? `${styles.star} ${styles.filled}` : styles.star}
    >
      <path d="M12 2.8l2.84 5.75 6.35.92-4.6 4.48 1.09 6.33L12 17.29l-5.68 2.99 1.09-6.33-4.6-4.48 6.35-.92z" />
    </svg>
  );
}

interface StarsProps {
  stars: number;
  size?: "sm" | "md";
}

/** Sterne nur zur Anzeige, z. B. bei Freunden; der Screenreader liest «4 von 5 Sternen». */
export function Stars({ stars, size = "sm" }: StarsProps) {
  return (
    <span role="img" aria-label={starsLabel(stars)} className={`${styles.stars} ${styles[size]}`}>
      {STEPS.map((step) => (
        <Star key={step} filled={step <= stars} />
      ))}
    </span>
  );
}

interface StarRatingProps {
  /** Aktuelle Sterne, `null` ohne Bewertung. */
  value: number | null;
  /** Neue Sterne; ein Klick auf die gewählte Zahl entfernt die Bewertung (`null`). */
  onChange: (stars: number | null) => void;
  /** Beschriftung der Gruppe, z. B. «Bewertung für Dune». */
  label: string;
  busy?: boolean;
  size?: "sm" | "md";
}

/**
 * Bewerten mit 1 bis 5 Sternen: fünf Umschalt-Buttons (aria-pressed auf der gewählten Zahl),
 * Vorschau beim Darüberfahren. Ein zweiter Klick auf die gewählte Zahl entfernt die Bewertung.
 */
export function StarRating({ value, onChange, label, busy = false, size = "md" }: StarRatingProps) {
  const [preview, setPreview] = useState<number | null>(null);
  const shown = preview ?? value ?? 0;

  return (
    <div
      role="group"
      aria-label={label}
      aria-busy={busy || undefined}
      className={`${styles.stars} ${styles.interactive} ${styles[size]}`}
      onMouseLeave={() => setPreview(null)}
    >
      {STEPS.map((step) => (
        <button
          key={step}
          type="button"
          className={styles.button}
          aria-pressed={value === step}
          aria-label={value === step ? `${starsLabel(step)} (entfernen)` : starsLabel(step)}
          title={step === 1 ? "1 Stern" : `${step} Sterne`}
          disabled={busy}
          onMouseEnter={() => setPreview(step)}
          onFocus={() => setPreview(step)}
          onBlur={() => setPreview(null)}
          onClick={() => {
            setPreview(null);
            onChange(value === step ? null : step);
          }}
        >
          <Star filled={step <= shown} />
        </button>
      ))}
    </div>
  );
}
