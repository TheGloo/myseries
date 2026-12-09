import { MAX_QUERY_LENGTH } from "@/lib/api";

import styles from "./SearchForm.module.css";

interface SearchFormProps {
  query?: string;
  /** `large`: grosses Suchfeld für den Hero der Startseite. */
  size?: "default" | "large";
}

/** Suchformular (GET auf /search), funktioniert ohne JavaScript. */
export function SearchForm({ query = "", size = "default" }: SearchFormProps) {
  const className = size === "large" ? `${styles.form} ${styles.large}` : styles.form;
  return (
    <form action="/search" method="get" role="search" className={className}>
      <label htmlFor="search-q" className={styles.label}>
        Film oder Serie suchen
      </label>
      <input
        id="search-q"
        type="search"
        name="q"
        defaultValue={query}
        maxLength={MAX_QUERY_LENGTH}
        required
        placeholder="z. B. The Matrix"
        className={styles.input}
      />
      <button type="submit" className={`btn btn-primary ${styles.button}`}>
        Suchen
      </button>
    </form>
  );
}
