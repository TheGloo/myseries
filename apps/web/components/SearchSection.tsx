import type { ReactNode } from "react";

import { Pagination } from "@/components/Pagination";
import { SearchResults } from "@/components/SearchResults";
import { isRateLimitError, searchTitles, type SearchPage } from "@/lib/api";
import { rateLimitRetryText, SEARCH_RATE_LIMIT_TITLE } from "@/lib/format";
import { MAX_SEARCH_PAGE } from "@/lib/search-constants";

import styles from "./SearchSection.module.css";

/** Ergebnis einer Suche: Treffer, Rate-Limit (429) oder Fehler (API nicht verfügbar). */
export type SearchOutcome =
  | { status: "ready"; data: SearchPage }
  | { status: "rate_limited"; retryAfterSeconds: number | null }
  | { status: "error" };

/** Lädt eine Suchseite über die API (`/titles/search`) und fängt Fehler als Zustand ab. */
export async function loadSearch(query: string, page: number): Promise<SearchOutcome> {
  try {
    return { status: "ready", data: await searchTitles(query, page) };
  } catch (error) {
    if (isRateLimitError(error)) {
      return { status: "rate_limited", retryAfterSeconds: error.retryAfterSeconds };
    }
    return { status: "error" };
  }
}

interface SearchSectionProps {
  /** Bereits getrimmter und gekürzter Suchbegriff (nicht leer). */
  query: string;
  outcome: SearchOutcome;
}

/**
 * Suchergebnisse der Startseite: Ergebnisliste mit Pagination bzw. Leer-, Fehler- oder
 * Rate-Limit-Zustand als Karte. Die Daten lädt die Seite vorher mit `loadSearch`.
 */
export function SearchSection({ query, outcome }: SearchSectionProps) {
  let content: ReactNode;
  if (outcome.status === "rate_limited") {
    content = (
      <div role="alert" className={`card ${styles.state} ${styles.error}`}>
        <p className={styles.stateTitle}>{SEARCH_RATE_LIMIT_TITLE}</p>
        <p className={styles.stateText}>{rateLimitRetryText(outcome.retryAfterSeconds)}</p>
      </div>
    );
  } else if (outcome.status === "error") {
    content = (
      <div role="alert" className={`card ${styles.state} ${styles.error}`}>
        <p className={styles.stateTitle}>Die Suche ist gerade nicht verfügbar.</p>
        <p className={styles.stateText}>Bitte versuche es später erneut.</p>
      </div>
    );
  } else if (outcome.data.results.length === 0) {
    content = (
      <div className={`card ${styles.state}`}>
        <p className={styles.stateTitle}>Keine Treffer für «{query}».</p>
        <p className={styles.stateText}>
          Prüfe die Schreibweise oder versuche es mit einem anderen Titel.
        </p>
      </div>
    );
  } else {
    content = (
      <>
        <SearchResults results={outcome.data.results} />
        <Pagination
          query={query}
          page={outcome.data.page}
          totalPages={Math.min(outcome.data.totalPages, MAX_SEARCH_PAGE)}
        />
      </>
    );
  }

  return (
    <section aria-labelledby="search-results-title" className={styles.section}>
      <h2 id="search-results-title" className={styles.heading}>
        Ergebnisse für «{query}»
      </h2>
      {content}
    </section>
  );
}
