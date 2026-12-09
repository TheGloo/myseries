"use client";

import { type KeyboardEvent, useRef, useState } from "react";

import { applyThemeInDocument, type Theme, THEMES } from "@/lib/theme";

import styles from "./ThemeSwitcher.module.css";

const THEME_LABELS: Record<Theme, string> = {
  bordeaux: "Bordeaux",
  toxic: "Toxic",
};

type ThemeSwitcherProps = {
  /** Vom Server aus dem Cookie ermitteltes Thema. */
  initialTheme: Theme;
};

/**
 * Umschalter zwischen den Farbthemen als Radiogruppe (Pfeiltasten wechseln, Tab springt nur auf
 * die aktive Option). Setzt `data-theme` am `<html>`-Element sofort und speichert die Wahl im
 * Cookie, damit der Server beim nächsten Request das richtige Thema ausliefert.
 */
export function ThemeSwitcher({ initialTheme }: ThemeSwitcherProps) {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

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
        return (
          <button
            key={option}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={THEME_LABELS[option]}
            title={THEME_LABELS[option]}
            tabIndex={checked ? 0 : -1}
            className={`${styles.swatch} ${styles[option]}`}
            onClick={() => applyTheme(option)}
            onKeyDown={(event) => handleKeyDown(event, index)}
          />
        );
      })}
    </div>
  );
}
