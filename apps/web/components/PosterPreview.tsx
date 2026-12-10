import Image from "next/image";

import { tmdbImageUrl } from "@/lib/format";
import { previewPostersOf, WATCHLIST_PREVIEW_POSTERS } from "@/lib/watchlists";

import styles from "./PosterPreview.module.css";

/** Anzahl Poster-Plätze in der Vorschau einer Karte. */
const PREVIEW_SLOTS = WATCHLIST_PREVIEW_POSTERS;

/** Felder einer Liste, die die Vorschau braucht (eigene und freigegebene Watchlists). */
export interface PosterPreviewList {
  itemCount: number;
  previewPosters?: unknown;
}

/**
 * Postervorschau einer Liste (rein dekorativ, `aria-hidden`): die Poster der zuletzt
 * hinzugefügten Einträge aus `previewPosters` (w185 via next/image). Übrige Plätze zeigen eine
 * gefüllte Platzhalterfläche, solange die Liste weitere Einträge (ohne Poster) hat, sonst eine
 * leere. Die Plätze haben fest 2:3, das Bild füllt sie aus (kein Layout-Sprung beim Laden).
 */
export function PosterPreview({ list }: { list: PosterPreviewList }) {
  const posters = previewPostersOf(list);
  const filled = Math.min(Math.max(list.itemCount, posters.length, 0), PREVIEW_SLOTS);
  return (
    <span className={styles.preview} aria-hidden="true" data-testid="poster-preview">
      {Array.from({ length: PREVIEW_SLOTS }, (_, index) => {
        const src = tmdbImageUrl(posters[index] ?? null, "w185");
        if (src) {
          return (
            <span key={index} className={`${styles.slot} ${styles.slotImage}`}>
              <Image src={src} alt="" fill sizes="185px" className={styles.slotPoster} />
            </span>
          );
        }
        return (
          <span
            key={index}
            className={index < filled ? `${styles.slot} ${styles.slotFilled}` : styles.slot}
            data-slot={index < filled ? "filled" : "empty"}
          />
        );
      })}
    </span>
  );
}
