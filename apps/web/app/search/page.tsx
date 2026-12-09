import type { Metadata } from "next";
import type { ReactNode } from "react";

import { Pagination } from "@/components/Pagination";
import { SearchForm } from "@/components/SearchForm";
import { SearchResults } from "@/components/SearchResults";
import { MAX_QUERY_LENGTH, MAX_SEARCH_PAGE, searchTitles, type SearchPage } from "@/lib/api";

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
    try {
      data = await searchTitles(query, page);
    } catch {
      data = null;
    }

    if (!data) {
      content = (
        <p role="alert" className="error">
          Die Suche ist gerade nicht verfügbar. Bitte versuche es später erneut.
        </p>
      );
    } else if (data.results.length === 0) {
      content = <p>Keine Treffer für «{query}».</p>;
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
      <h1>Suche</h1>
      <SearchForm query={query} />
      {query ? null : <p>Gib einen Film- oder Serientitel ein.</p>}
      {content}
    </main>
  );
}
