import type { Metadata } from "next";
import type { ReactNode } from "react";

import { Pagination } from "@/components/Pagination";
import { SearchForm } from "@/components/SearchForm";
import { SearchResults } from "@/components/SearchResults";
import {
  isRateLimitError,
  MAX_QUERY_LENGTH,
  MAX_SEARCH_PAGE,
  searchTitles,
  type SearchPage,
} from "@/lib/api";
import { rateLimitRetryText, SEARCH_RATE_LIMIT_TITLE } from "@/lib/format";

import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "Suche – MySeries",
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function parsePage(value: string): number {
  const page = /^\d+$/.test(value) ? Number(value) : 1;
  return Math.min(Math.max(page, 1), MAX_SEARCH_PAGE);
}

export default async function SearchRoute({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const query = first(params.q).trim().slice(0, MAX_QUERY_LENGTH);
  const page = parsePage(first(params.page));

  let content: ReactNode = null;
  if (query) {
    let data: SearchPage | null = null;
    let rateLimited: { retryAfterSeconds: number | null } | null = null;
    try {
      data = await searchTitles(query, page);
    } catch (error) {
      data = null;
      if (isRateLimitError(error)) {
        rateLimited = { retryAfterSeconds: error.retryAfterSeconds };
      }
    }

    if (rateLimited) {
      content = (
        <div role="alert" className={`card ${styles.state} ${styles.error}`}>
          <p className={styles.stateTitle}>{SEARCH_RATE_LIMIT_TITLE}</p>
          <p className={styles.stateText}>{rateLimitRetryText(rateLimited.retryAfterSeconds)}</p>
        </div>
      );
    } else if (!data) {
      content = (
        <div role="alert" className={`card ${styles.state} ${styles.error}`}>
          <p className={styles.stateTitle}>Die Suche ist gerade nicht verfügbar.</p>
          <p className={styles.stateText}>Bitte versuche es später erneut.</p>
        </div>
      );
    } else if (data.results.length === 0) {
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
          <SearchResults results={data.results} />
          <Pagination
            query={query}
            page={data.page}
            totalPages={Math.min(data.totalPages, MAX_SEARCH_PAGE)}
          />
        </>
      );
    }
  }

  return (
    <main>
      <h1 className={styles.heading}>Suche</h1>
      <SearchForm query={query} />
      {query ? null : <p className="muted">Gib einen Film- oder Serientitel ein.</p>}
      {content}
    </main>
  );
}
