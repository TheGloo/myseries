import Link from "next/link";

import { SearchForm } from "@/components/SearchForm";
import { loadSearch, SearchSection } from "@/components/SearchSection";
import { MAX_QUERY_LENGTH, MAX_SEARCH_PAGE } from "@/lib/search-constants";
import { getCurrentUser } from "@/lib/session";

import styles from "./page.module.css";

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function parsePage(value: string): number {
  const page = /^\d+$/.test(value) ? Number(value) : 1;
  return Math.min(Math.max(page, 1), MAX_SEARCH_PAGE);
}

/**
 * Startseite und zugleich Suche: Hero mit grossem Suchfeld. Mit `?q=…&page=…` stehen die
 * Suchergebnisse direkt darunter, ohne Suchbegriff der Schnellzugriff für eingeloggte Nutzer.
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const query = first(params.q).trim().slice(0, MAX_QUERY_LENGTH);
  const page = parsePage(first(params.page));
  const [user, outcome] = await Promise.all([
    getCurrentUser(),
    query ? loadSearch(query, page) : null,
  ]);

  return (
    <main>
      <section className={styles.hero} aria-labelledby="home-title">
        <h1 id="home-title" className={styles.title}>
          MySeries
        </h1>
        <p className={styles.lead}>
          Erstelle Watchlists für Filme und Serien, erhalte Alerts, sobald neuer Content erscheint,
          und schau dir die Profile deiner Freunde an.
        </p>
        <div className={styles.search}>
          <SearchForm size="large" query={query} />
        </div>
      </section>

      {query && outcome ? (
        <SearchSection query={query} outcome={outcome} />
      ) : user ? (
        <nav aria-label="Schnellzugriff" className={styles.quick}>
          <Link href="/watchlists" className={`card ${styles.quickLink}`}>
            <span className={styles.quickTitle}>Meine Watchlists</span>
            <span className={styles.quickText}>Listen verwalten und Fortschritt verfolgen</span>
          </Link>
          <Link href="/freunde" className={`card ${styles.quickLink}`}>
            <span className={styles.quickTitle}>Freunde</span>
            <span className={styles.quickText}>Profile und Watchlists deiner Freunde ansehen</span>
          </Link>
        </nav>
      ) : null}
    </main>
  );
}
