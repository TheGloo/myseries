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

/**
 * Seitennummern rund um die aktuelle Seite: immer erste und letzte Seite, dazu die Nachbarn der
 * aktuellen Seite; Lücken werden als `null` (Auslassung) markiert.
 */
export function pageNumbers(page: number, totalPages: number): (number | null)[] {
  const wanted = new Set([1, page - 1, page, page + 1, totalPages]);
  const sorted = [...wanted].filter((n) => n >= 1 && n <= totalPages).sort((a, b) => a - b);
  const result: (number | null)[] = [];
  sorted.forEach((n, index) => {
    const previous = sorted[index - 1];
    if (previous !== undefined && n - previous > 1) {
      result.push(n - previous === 2 ? n - 1 : null);
    }
    result.push(n);
  });
  return result;
}

/** Seitennavigation der Suchergebnisse: Zurück/Weiter, Seitennummern, aktuelle Seite hervorgehoben. */
export function Pagination({ query, page, totalPages }: PaginationProps) {
  if (totalPages <= 1) {
    return null;
  }
  return (
    <nav aria-label="Seiten" className={styles.pagination}>
      <p className={styles.status}>
        Seite {page} von {totalPages}
      </p>
      <ul className={styles.list}>
        {page > 1 ? (
          <li>
            <Link href={pageHref(query, page - 1)} rel="prev" className="btn btn-secondary">
              Zurück
            </Link>
          </li>
        ) : null}
        {pageNumbers(page, totalPages).map((n, index) =>
          n === null ? (
            <li key={`gap-${index}`} className={styles.gap} aria-hidden="true">
              …
            </li>
          ) : (
            <li key={n}>
              <Link
                href={pageHref(query, n)}
                aria-label={`Seite ${n}`}
                aria-current={n === page ? "page" : undefined}
                className={`btn ${n === page ? "btn-primary" : "btn-secondary"} ${styles.number}`}
              >
                {n}
              </Link>
            </li>
          ),
        )}
        {page < totalPages ? (
          <li>
            <Link href={pageHref(query, page + 1)} rel="next" className="btn btn-secondary">
              Weiter
            </Link>
          </li>
        ) : null}
      </ul>
    </nav>
  );
}
