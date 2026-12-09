import type { SearchItem } from "@/lib/api";
import { releaseYear, tmdbImageUrl, typeLabel } from "@/lib/format";

import { PosterGrid } from "./PosterGrid";

/** Basis-Badge je Typ: Film in `accent`, Serie in `primary`. */
const BADGE_CLASS: Record<SearchItem["type"], string> = {
  movie: "badge badge-accent",
  tv: "badge badge-primary",
};

/** Ergebnisse der Suche im PosterGrid mit Poster, Name, Jahr und Typ-Badge. */
export function SearchResults({ results }: { results: SearchItem[] }) {
  return (
    <PosterGrid
      ariaLabel="Suchergebnisse"
      items={results.map((item) => ({
        id: item.id,
        href: `/titles/${item.id}`,
        title: item.name,
        posterUrl: tmdbImageUrl(item.posterPath, "w342"),
        subtitle: releaseYear(item.releaseDate) ?? undefined,
        badge: <span className={BADGE_CLASS[item.type]}>{typeLabel(item.type)}</span>,
      }))}
    />
  );
}
