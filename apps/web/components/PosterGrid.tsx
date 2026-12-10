import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import styles from "./PosterGrid.module.css";

export interface PosterGridItem {
  id: string | number;
  href: string;
  title: string;
  /** Vollständige Bild-URL (z. B. `tmdbImageUrl(path, "w342")`); ohne Bild wird ein Platzhalter gezeigt. */
  posterUrl?: string | null;
  subtitle?: string;
  /** Oben rechts auf dem Poster; mit `actions` oben links. */
  badge?: ReactNode;
  /** Bedienelement oben rechts auf dem Poster, z. B. ein Menü-Button (nicht Teil des Links). */
  actions?: ReactNode;
  /** Zusatzinhalt unter dem Link, z. B. der Fortschritt (nicht Teil des Links). */
  footer?: ReactNode;
}

interface PosterGridProps {
  items: PosterGridItem[];
  ariaLabel?: string;
  /** `grid` (Standard): mehrspaltiges Raster. `row`: eine Reihe, die waagrecht scrollt. */
  layout?: "grid" | "row";
}

/** Initialen aus den ersten (höchstens zwei) Wörtern des Titels, z. B. «Breaking Bad» → «BB». */
export function titleInitials(title: string): string {
  const words = title
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean);
  const initials = words
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("");
  return initials.toLocaleUpperCase("de-CH") || "?";
}

// Spaltenbreiten passend zu den Breakpoints in PosterGrid.module.css (2 bis 6 Spalten).
const IMAGE_SIZES =
  "(min-width: 1280px) 180px, (min-width: 1024px) 20vw, (min-width: 768px) 25vw, (min-width: 480px) 33vw, 50vw";
// Feste Spaltenbreite der Reihe (siehe .row in PosterGrid.module.css).
const ROW_IMAGE_SIZES = "(min-width: 768px) 160px, 136px";

/**
 * Responsives Poster-Raster (2 Spalten auf dem Handy bis 8 auf grossen Bildschirmen), Poster im
 * Format 2:3. Mit `layout="row"` eine einzelne, waagrecht scrollende Reihe.
 */
export function PosterGrid({ items, ariaLabel, layout = "grid" }: PosterGridProps) {
  return (
    <ul className={layout === "row" ? styles.row : styles.grid} aria-label={ariaLabel}>
      {items.map((item) => (
        <li key={item.id} className={styles.item}>
          <Link href={item.href} className={styles.link}>
            <span className={styles.poster}>
              {item.posterUrl ? (
                <Image
                  src={item.posterUrl}
                  alt={item.title}
                  fill
                  sizes={layout === "row" ? ROW_IMAGE_SIZES : IMAGE_SIZES}
                  loading="lazy"
                  className={styles.image}
                />
              ) : (
                <span
                  className={styles.placeholder}
                  data-testid="poster-placeholder"
                  aria-hidden="true"
                >
                  {titleInitials(item.title)}
                </span>
              )}
              {item.badge ? (
                <span
                  className={item.actions ? `${styles.badge} ${styles.badgeStart}` : styles.badge}
                >
                  {item.badge}
                </span>
              ) : null}
            </span>
            <span className={styles.title}>{item.title}</span>
            {item.subtitle ? <span className={styles.subtitle}>{item.subtitle}</span> : null}
          </Link>
          {item.actions ? <div className={styles.actions}>{item.actions}</div> : null}
          {item.footer ? <div className={styles.footer}>{item.footer}</div> : null}
        </li>
      ))}
    </ul>
  );
}
