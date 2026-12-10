import { ApiError, parseRetryAfter, readErrorCode } from "@/lib/api-errors";
import { serverClientIpHeaders } from "@/lib/client-ip-headers";
import { readWatchProviders, type WatchProviders } from "@/lib/watch-providers";

/**
 * Zugriff auf die MySeries-API (apps/api) aus Server Components.
 * Die Web-App spricht nie direkt mit TMDB; alle Katalogdaten kommen über die API.
 */

export type TitleType = "movie" | "tv";

export interface SearchItem {
  id: string;
  type: TitleType;
  tmdbId: number;
  name: string;
  posterPath: string | null;
  releaseDate: string | null;
  overview: string | null;
}

export interface SearchPage {
  page: number;
  totalPages: number;
  results: SearchItem[];
}

export interface Episode {
  /** Interne Episoden-ID (für den Episodenfortschritt `/me/progress/episodes/:episodeId`). */
  id: string;
  episodeNumber: number;
  name: string;
  overview: string | null;
  airDate: string | null;
  runtime: number | null;
}

export interface Season {
  seasonNumber: number;
  name: string;
  overview: string | null;
  airDate: string | null;
  posterPath: string | null;
  episodeCount: number;
  episodes: Episode[];
}

/** Antwort von GET /titles/:id. */
export interface Title {
  /**
   * Interne Datenbank-ID der API (cuid). Nicht für API-Routen oder Links verwenden,
   * dafür `publicId` nehmen.
   */
  id: string;
  /**
   * Öffentliche Titel-ID im Format `<type>-<tmdbId>` (z. B. `movie-603`, `tv-1399`).
   * Für alle Routen unter `/titles/:id` (Watchlist, Alerts, Fortschritt) und Links auf `/titles/...`.
   */
  publicId: string;
  type: TitleType;
  tmdbId: number;
  name: string;
  originalName: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  overview: string | null;
  genres: string[];
  releaseDate: string | null;
  runtime: number | null;
  status: string | null;
  fetchedAt: string;
  seasons?: Season[];
}

/** Client-taugliche Suchkonstanten liegen in lib/search-constants.ts (ohne next/headers). */
export { MAX_QUERY_LENGTH, MAX_SEARCH_PAGE } from "@/lib/search-constants";

/** Format der öffentlichen Titel-ID, z. B. `movie-603` oder `tv-1399`. */
export const TITLE_ID_PATTERN = /^(movie|tv)-[1-9][0-9]{0,9}$/;

const DEFAULT_API_URL = "http://localhost:3001";

/**
 * Timeout für das Laden eines Titels in Millisekunden. Liegt bewusst unter dem
 * Vercel-Funktionslimit, damit die Seite kontrolliert die Fehlermeldung zeigt,
 * statt dass die Funktion hart abgebrochen wird.
 */
export const TITLE_FETCH_TIMEOUT_MS = 15_000;

export {
  ApiError,
  isRateLimited,
  isRateLimitError,
  parseRetryAfter,
  RATE_LIMITED_CODE,
  readErrorCode,
} from "@/lib/api-errors";

/**
 * Basis-URL der API für serverseitige Aufrufe (Server Components, Proxy, Rewrite in next.config).
 * Der Browser spricht die API nie direkt an, sondern immer über `/api/...` (Rewrite).
 */
export function apiBaseUrl(): string {
  const url = process.env.API_URL?.trim() || DEFAULT_API_URL;
  return url.replace(/\/+$/, "");
}

async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    const headers = new Headers(init?.headers);
    headers.set("accept", "application/json");
    for (const [name, value] of Object.entries(await serverClientIpHeaders())) {
      headers.set(name, value);
    }
    response = await fetch(`${apiBaseUrl()}${path}`, { ...init, headers });
  } catch (error) {
    throw new ApiError(0, `API nicht erreichbar: ${describeFetchError(error)}`);
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      `API antwortete mit Status ${response.status}`,
      await readErrorCode(response),
      parseRetryAfter(response.headers.get("retry-after")),
    );
  }
  try {
    // Auch das Lesen des Bodys kann durch ein Timeout-Signal abgebrochen werden.
    return (await response.json()) as T;
  } catch (error) {
    throw new ApiError(0, `API-Antwort nicht lesbar: ${describeFetchError(error)}`);
  }
}

function describeFetchError(error: unknown): string {
  // DOMException ist nicht in jeder Laufzeit eine Error-Instanz, deshalb über den Namen prüfen.
  const name = (error as { name?: unknown } | null)?.name;
  if (name === "TimeoutError" || name === "AbortError") {
    return "Zeitüberschreitung oder Abbruch";
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Sucht Filme und Serien über GET /titles/search.
 * Bei überschrittenem Rate-Limit wirft sie einen ApiError, für den {@link isRateLimitError} gilt.
 */
export function searchTitles(query: string, page = 1): Promise<SearchPage> {
  const params = new URLSearchParams({ q: query, page: String(page) });
  return getJson<SearchPage>(`/titles/search?${params.toString()}`, { cache: "no-store" });
}

/** Timeout für «Im Trend»: Die Startseite wartet nicht länger darauf, sondern lässt es weg. */
export const TRENDING_FETCH_TIMEOUT_MS = 5_000;

/** Angesagte Filme und Serien der Woche über GET /titles/trending (die API hält sie vor). */
export async function getTrending(): Promise<SearchItem[]> {
  const data = await getJson<{ results: SearchItem[] }>("/titles/trending", {
    cache: "no-store",
    signal: AbortSignal.timeout(TRENDING_FETCH_TIMEOUT_MS),
  });
  return data.results;
}

/** Timeout für «Wo schauen?»: Die Titelseite wartet nicht länger darauf, sondern lässt es weg. */
export const PROVIDERS_FETCH_TIMEOUT_MS = 5_000;

/**
 * Angebote eines Titels über GET /titles/:id/providers. `null` bei ungültiger ID, unbekanntem
 * Titel oder unerwarteter Antwort; andere Fehler werden geworfen.
 */
export async function getWatchProviders(id: string): Promise<WatchProviders | null> {
  if (!TITLE_ID_PATTERN.test(id)) {
    return null;
  }
  try {
    const data = await getJson<unknown>(`/titles/${encodeURIComponent(id)}/providers`, {
      cache: "no-store",
      signal: AbortSignal.timeout(PROVIDERS_FETCH_TIMEOUT_MS),
    });
    return readWatchProviders(data);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
      return null;
    }
    throw error;
  }
}

/**
 * Lädt einen Titel über GET /titles/:id; liefert `null`, wenn der Titel unbekannt ist.
 *
 * Bricht nach {@link TITLE_FETCH_TIMEOUT_MS} ab (ApiError mit Status 0).
 * Bewusst `no-store`: Serien mit vielen Staffeln und Episoden können über 2 MB gross
 * werden; der Next.js-Data-Cache weist solche Einträge ab (Fehler im Dev-Modus,
 * Warnung und kein Caching in Produktion). Die API hält die TMDB-Daten selbst vor.
 */
export async function getTitle(id: string): Promise<Title | null> {
  if (!TITLE_ID_PATTERN.test(id)) {
    return null;
  }
  try {
    return await getJson<Title>(`/titles/${encodeURIComponent(id)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(TITLE_FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    // 400 = ID ausserhalb des gültigen Bereichs, 404 = bei TMDB unbekannt.
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) {
      return null;
    }
    throw error;
  }
}
