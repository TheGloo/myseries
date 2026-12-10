import styles from "./SearchForm.module.css";
import { SearchSuggestions } from "./SearchSuggestions";

interface SearchFormProps {
  query?: string;
  /** `large`: grosses Suchfeld für den Hero der Startseite. */
  size?: "default" | "large";
}

/**
 * Suchformular (GET auf die Startseite `/`, die auch die Ergebnisse zeigt), funktioniert ohne JavaScript. Mit JavaScript zeigt das Feld
 * während der Eingabe eine Live-Vorschau (siehe SearchSuggestions).
 */
export function SearchForm({ query = "", size = "default" }: SearchFormProps) {
  const className = size === "large" ? `${styles.form} ${styles.large}` : styles.form;
  return (
    <form action="/" method="get" role="search" className={className}>
      <label htmlFor="search-q" className={styles.label}>
        Film oder Serie suchen
      </label>
      <span className={styles.icon} aria-hidden="true">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          focusable="false"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </span>
      {/* key: Bei Navigation zu einem anderen ?q= (z. B. Zurück) wird das Feld neu vorbelegt. */}
      <SearchSuggestions
        key={query}
        inputId="search-q"
        query={query}
        inputClassName={styles.input}
      />
      <button type="submit" className={`btn btn-primary ${styles.button}`}>
        Suchen
      </button>
    </form>
  );
}
