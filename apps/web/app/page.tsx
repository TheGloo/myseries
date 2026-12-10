import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { ContinueWatching } from "@/components/ContinueWatching";
import { FriendsWatching } from "@/components/FriendsWatching";
import { SearchForm } from "@/components/SearchForm";
import { loadSearch, SearchSection } from "@/components/SearchSection";
import { loadTrending, TrendingSection } from "@/components/TrendingSection";
import { MAX_QUERY_LENGTH, MAX_SEARCH_PAGE } from "@/lib/search-constants";
import { getCurrentUser } from "@/lib/session";
import { getUpNext } from "@/lib/up-next-server";

import styles from "./page.module.css";

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function parsePage(value: string): number {
  const page = /^\d+$/.test(value) ? Number(value) : 1;
  return Math.min(Math.max(page, 1), MAX_SEARCH_PAGE);
}

/** Suchbegriff aus `?q=`: getrimmt und auf die erlaubte Länge gekürzt, sonst leer. */
function readQuery(params: SearchParams): string {
  return first(params.q).trim().slice(0, MAX_QUERY_LENGTH);
}

/** Tab-Titel: Während einer Suche steht der Suchbegriff vorne, sonst gilt «MySeries» (Layout). */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const query = readQuery(await searchParams);
  return query ? { title: `${query} – Suche – MySeries` } : {};
}

/** Linien-Symbole (24×24, dekorativ) für Schnellzugriff und Funktionen. */
const ICONS: Record<"list" | "bell" | "people" | "calendar" | "chart", ReactNode> = {
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  list: <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />,
  calendar: (
    <path d="M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" />
  ),
  bell: <path d="M12 3a6 6 0 0 0-6 6v3.5L4 16h16l-2-3.5V9a6 6 0 0 0-6-6Zm-2 15a2 2 0 0 0 4 0" />,
  people: (
    <path d="M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm11.5 9v-1a4 4 0 0 0-3-3.87M15 4.13a3 3 0 0 1 0 5.74" />
  ),
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <span className={styles.icon} aria-hidden="true">
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        {ICONS[name]}
      </svg>
    </span>
  );
}

const FEATURES: { icon: keyof typeof ICONS; title: string; text: string }[] = [
  {
    icon: "list",
    title: "Watchlists",
    text: "Sammle Filme und Serien in Listen und verfolge deinen Fortschritt pro Episode.",
  },
  {
    icon: "bell",
    title: "Alerts",
    text: "Werde benachrichtigt, sobald neue Staffeln oder Episoden erscheinen.",
  },
  {
    icon: "people",
    title: "Freunde",
    text: "Vergleiche Statistiken und stöbere in den Watchlists deiner Freunde.",
  },
];

/**
 * Startseite und zugleich Suche: Hero mit grossem Suchfeld. Mit `?q=…&page=…` wird der Hero
 * kompakt (ohne Einleitung), damit die Suchergebnisse direkt darunter auch auf dem Handy ohne
 * Scrollen sichtbar sind. Ohne Suchbegriff sehen Eingeloggte «Weiterschauen» (falls es Serien
 * gibt) und den Schnellzugriff, Gäste die Funktionen; darunter alle «Im Trend» (falls verfügbar).
 */
export default async function HomePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const query = readQuery(params);
  const page = parsePage(first(params.page));
  // Parallel: Login-Zustand, Suche bzw. (ohne Suchbegriff) «Weiterschauen» und «Im Trend».
  // getUpNext liefert ohne Session-Cookie sofort null, Gäste lösen also keinen zusätzlichen
  // API-Aufruf dafür aus.
  const [user, outcome, upNext, trending] = await Promise.all([
    getCurrentUser(),
    query ? loadSearch(query, page) : null,
    query ? null : getUpNext(),
    query ? null : loadTrending(),
  ]);
  const trendingSection =
    trending && trending.length > 0 ? <TrendingSection items={trending} /> : null;

  return (
    <main>
      <section
        className={query ? `${styles.hero} ${styles.compact}` : styles.hero}
        aria-labelledby="home-title"
      >
        {query ? null : <p className={styles.eyebrow}>Filme &amp; Serien im Blick</p>}
        <h1 id="home-title" className={styles.title}>
          MySeries
        </h1>
        {query ? null : (
          <p className={styles.lead}>
            Erstelle Watchlists für Filme und Serien, erhalte Alerts, sobald neuer Content
            erscheint, und schau dir die Profile deiner Freunde an.
          </p>
        )}
        <div className={styles.search}>
          <SearchForm size="large" query={query} />
        </div>
      </section>

      {query && outcome ? (
        <SearchSection query={query} outcome={outcome} />
      ) : user ? (
        <>
          {upNext && upNext.length > 0 ? <ContinueWatching initialItems={upNext} /> : null}
          <FriendsWatching hideWhenEmpty />
          <nav aria-label="Schnellzugriff" className={styles.quick}>
            <Link href="/watchlists" className={styles.quickLink}>
              <Icon name="list" />
              <span className={styles.quickBody}>
                <span className={styles.quickTitle}>Meine Watchlists</span>
                <span className={styles.quickText}>Listen verwalten und Fortschritt verfolgen</span>
              </span>
              <span className={styles.arrow} aria-hidden="true">
                →
              </span>
            </Link>
            <Link href="/demnaechst" className={styles.quickLink}>
              <Icon name="calendar" />
              <span className={styles.quickBody}>
                <span className={styles.quickTitle}>Demnächst</span>
                <span className={styles.quickText}>
                  Kommende Episoden und Kinostarts deiner Titel
                </span>
              </span>
              <span className={styles.arrow} aria-hidden="true">
                →
              </span>
            </Link>
            <Link href="/rueckblick" className={styles.quickLink}>
              <Icon name="chart" />
              <span className={styles.quickBody}>
                <span className={styles.quickTitle}>Wochenrückblick</span>
                <span className={styles.quickText}>Was du diese Woche geschaut hast</span>
              </span>
              <span className={styles.arrow} aria-hidden="true">
                →
              </span>
            </Link>
            <Link href="/freunde" className={styles.quickLink}>
              <Icon name="people" />
              <span className={styles.quickBody}>
                <span className={styles.quickTitle}>Freunde</span>
                <span className={styles.quickText}>
                  Profile und Watchlists deiner Freunde ansehen
                </span>
              </span>
              <span className={styles.arrow} aria-hidden="true">
                →
              </span>
            </Link>
          </nav>
          {trendingSection}
        </>
      ) : (
        <>
          <ul className={styles.features} aria-label="Funktionen">
            {FEATURES.map((feature) => (
              <li key={feature.title} className={styles.feature}>
                <Icon name={feature.icon} />
                <h2 className={styles.featureTitle}>{feature.title}</h2>
                <p className={styles.featureText}>{feature.text}</p>
              </li>
            ))}
          </ul>
          {trendingSection}
        </>
      )}
    </main>
  );
}
