import Link from "next/link";

import styles from "./Pagination.module.css";

interface PaginationProps {
  query: string;
  page: number;
  totalPages: number;
}

function pageHref(query: string, page: number): string {
  const params = new URLSearchParams({ q: query });
  if (page > 1) {
    params.set("page", String(page));
  }
  return `/search?${params.toString()}`;
}

/** Vor/Zurück-Navigation für die Suchergebnisse. */
export function Pagination({ query, page, totalPages }: PaginationProps) {
  if (totalPages <= 1) {
    return null;
  }
  return (
    <nav aria-label="Seiten" className={styles.pagination}>
      {page > 1 ? (
        <Link href={pageHref(query, page - 1)} rel="prev">
          Zurück
        </Link>
      ) : null}
      <span>
        Seite {page} von {totalPages}
      </span>
      {page < totalPages ? (
        <Link href={pageHref(query, page + 1)} rel="next">
          Weiter
        </Link>
      ) : null}
    </nav>
  );
}
