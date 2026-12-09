import { MAX_QUERY_LENGTH } from "@/lib/api";

/** Suchformular (GET auf /search), funktioniert ohne JavaScript. */
export function SearchForm({ query = "" }: { query?: string }) {
  return (
    <form action="/search" method="get" role="search" className="search-form">
      <label htmlFor="search-q">Film oder Serie suchen</label>
      <input
        id="search-q"
        type="search"
        name="q"
        defaultValue={query}
        maxLength={MAX_QUERY_LENGTH}
        required
        placeholder="z. B. The Matrix"
      />
      <button type="submit">Suchen</button>
    </form>
  );
}
