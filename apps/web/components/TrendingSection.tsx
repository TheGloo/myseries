import { getTrending, type SearchItem } from "@/lib/api";

import { PosterGrid } from "./PosterGrid";
import { searchGridItem } from "./SearchResults";
import styles from "./TrendingSection.module.css";

/**
 * Lädt «Im Trend» für die Startseite. Fehler (API oder TMDB nicht erreichbar, Timeout) ergeben
 * `null`: Die Startseite lässt den Abschnitt dann einfach weg.
 */
export async function loadTrending(): Promise<SearchItem[] | null> {
  try {
    return await getTrending();
  } catch {
    return null;
  }
}

/** «Im Trend»: angesagte Filme und Serien der Woche als waagrecht scrollende Poster-Reihe. */
export function TrendingSection({ items }: { items: SearchItem[] }) {
  return (
    <section aria-labelledby="trending-title" className={styles.section}>
      <div className={styles.header}>
        <h2 id="trending-title" className={styles.heading}>
          Im Trend
        </h2>
        <p className={`muted ${styles.lead}`}>Diese Woche besonders gefragt</p>
      </div>
      <PosterGrid
        layout="row"
        ariaLabel="Angesagte Filme und Serien"
        items={items.map(searchGridItem)}
      />
    </section>
  );
}
