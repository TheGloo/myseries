import Link from "next/link";

import type { SearchItem } from "@/lib/api";
import { releaseYear, typeLabel } from "@/lib/format";

import { Poster } from "./Poster";

/** Ergebnisliste der Suche mit Poster, Name, Jahr und Typ-Badge. */
export function SearchResults({ results }: { results: SearchItem[] }) {
  return (
    <ul className="search-results" aria-label="Suchergebnisse">
      {results.map((item) => {
        const year = releaseYear(item.releaseDate);
        return (
          <li key={item.id}>
            <Link href={`/titles/${item.id}`} className="search-result">
              <Poster path={item.posterPath} name={item.name} width={92} />
              <span className="search-result-text">
                <span className="search-result-name">{item.name}</span>
                {year ? <span className="search-result-year"> ({year})</span> : null}{" "}
                <span className={`badge badge-${item.type}`}>{typeLabel(item.type)}</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
