/**
 * Konstanten der Titelsuche, die auch Client Components brauchen.
 * Bewusst ohne Abhängigkeiten: lib/api.ts nutzt serverseitig next/headers und darf deshalb
 * nicht als Laufzeitwert in Client Components importiert werden.
 */

/** Maximale Seitenzahl der Suche (TMDB-Limit, identisch mit der API). */
export const MAX_SEARCH_PAGE = 500;
/** Maximale Länge des Suchbegriffs (identisch mit der API-Validierung). */
export const MAX_QUERY_LENGTH = 100;
/** ID des Suchfelds im Hero der Startseite. */
export const SEARCH_INPUT_ID = "search-q";
/** Anker des Suchformulars auf der Startseite. */
export const SEARCH_ANCHOR = "suche";
/** Ziel des Nav-Links «Suche»: Startseite, Fokus ins Suchfeld (siehe SearchSuggestions). */
export const SEARCH_HREF = `/#${SEARCH_ANCHOR}`;
