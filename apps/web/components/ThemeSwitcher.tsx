"use client";

import { type KeyboardEvent, useId, useRef, useState } from "react";

import { applyThemeInDocument, type Theme, THEMES } from "@/lib/theme";

import styles from "./ThemeSwitcher.module.css";

const THEME_INFO: Record<Theme, { label: string; description: string }> = {
  bordeaux: { label: "Bordeaux", description: "Weinrot und Rosé mit Gold-Akzent" },
  toxic: { label: "Toxic", description: "Violett mit Neongrün-Akzent" },
  ozean: { label: "Ozean", description: "Tiefsee-Petrol mit Koralle-Akzent" },
  wald: { label: "Wald", description: "Tannengrün mit Orange-Akzent" },
  mitternacht: { label: "Mitternacht", description: "Nachtblau mit Eisblau-Akzent" },
  synthwave: { label: "Synthwave", description: "Retro-Magenta mit Cyan-Akzent" },
  graphit: { label: "Graphit", description: "Neutrales Anthrazit mit Orange" },
  kino: { label: "Kino", description: "Schwarz wie der Kinosaal, Popcorn-Gelb" },
  papier: { label: "Papier", description: "Hell: warmes Papier mit Tintenblau" },
  polar: { label: "Polar", description: "Hell: kühles Eisweiss mit Petrol" },
  sakura: { label: "Sakura", description: "Hell: Kirschblüten-Rosa mit Pflaume" },
  salbei: { label: "Salbei", description: "Hell: Salbeigrün mit Terrakotta" },
};

type ThemeSwitcherProps = {
  /** Vom Server aus dem Cookie ermitteltes Thema. */
  initialTheme: Theme;
};

/**
 * Auswahl des Farbthemas (Einstellungen → Darstellung) als Radiogruppe aus Karten mit Vorschau,
 * Name und Beschreibung (Pfeiltasten wechseln, Tab springt nur auf die aktive Option). Setzt
 * `data-theme` am `<html>`-Element sofort und speichert die Wahl im Cookie, damit der Server beim
 * nächsten Request das richtige Thema ausliefert.
 */
export function ThemeSwitcher({ initialTheme }: ThemeSwitcherProps) {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const idPrefix = useId();

  function applyTheme(next: Theme) {
    setTheme(next);
    applyThemeInDocument(next);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        nextIndex = (index + 1) % THEMES.length;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        nextIndex = (index - 1 + THEMES.length) % THEMES.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = THEMES.length - 1;
        break;
      default:
        return;
    }
    const next = THEMES[nextIndex];
    if (!next) {
      return;
    }
    event.preventDefault();
    applyTheme(next);
    buttons.current[nextIndex]?.focus();
  }

  return (
    <div className={styles.switcher} role="radiogroup" aria-label="Farbthema">
      {THEMES.map((option, index) => {
        const checked = option === theme;
        const { label, description } = THEME_INFO[option];
        const descriptionId = `${idPrefix}-${option}`;
        return (
          <button
            key={option}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={label}
            aria-describedby={descriptionId}
            tabIndex={checked ? 0 : -1}
            className={styles.option}
            onClick={() => applyTheme(option)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            <span className={`${styles.preview} ${styles[option]}`} aria-hidden="true" />
            <span className={styles.text}>
              <span className={styles.label}>{label}</span>
              <span id={descriptionId} className={styles.description}>
                {description}
              </span>
            </span>
            {/* Zustand nicht nur über Farbe: sichtbares «Aktiv» (für Screenreader aria-checked). */}
            <span className={styles.state} aria-hidden="true">
              {checked ? "Aktiv" : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
