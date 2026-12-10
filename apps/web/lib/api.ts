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

/** Maximale Seitenzahl der Suche (TMDB-Limit, identisch mit der API). */
export const MAX_SEARCH_PAGE = 500;
/** Maximale Länge des Suchbegriffs (identisch mit der API-Validierung). */
export const MAX_QUERY_LENGTH = 100;

/** Format der öffentlichen Titel-ID, z. B. `movie-603` oder `tv-1399`. */
export const TITLE_ID_PATTERN = /^(movie|tv)-[1-9][0-9]{0,9}$/;

const DEFAULT_API_URL = "http://localhost:3001";

/**
 * Timeout für das Laden eines Titels in Millisekunden. Liegt bewusst unter dem
 * Vercel-Funktionslimit, damit die Seite kontrolliert die Fehlermeldung zeigt,
 * statt dass die Funktion hart abgebrochen wird.
 */
export const TITLE_FETCH_TIMEOUT_MS = 15_000;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Fehlercode aus dem einheitlichen Fehlerformat `{ error: { code } }`, falls vorhanden. */
    readonly code: string | null = null,
    /** Wartezeit in Sekunden aus dem Header `Retry-After`, falls vorhanden und lesbar. */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Fehlercode der API bei überschrittenem Rate-Limit (HTTP 429). */
export const RATE_LIMITED_CODE = "RATE_LIMITED";

/** Rate-Limit erkennen: Status 429 oder Fehlercode `RATE_LIMITED` im Body. */
export function isRateLimited(status: number, code?: string | null): boolean {
  return status === 429 || code === RATE_LIMITED_CODE;
}

/** Prüft, ob ein Fehler ein Rate-Limit der API ist. */
export function isRateLimitError(error: unknown): error is ApiError {
  return error instanceof ApiError && isRateLimited(error.status, error.code);
}

/**
 * Liest den Header `Retry-After` (Sekunden oder HTTP-Datum) als ganze Sekunden.
 * Liefert `null`, wenn der Header fehlt oder nicht lesbar ist.
 */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  const raw = value?.trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) {
    return Number(raw);
  }
  const date = Date.parse(raw);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - now) / 1000));
}

/** Liest den Fehlercode aus dem einheitlichen Fehlerformat `{ error: { code } }`. */
export async function readErrorCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { error?: { code?: unknown } } | null;
    const code = body?.error?.code;
    return typeof code === "string" ? code : null;
  } catch {
    return null;
  }
}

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
    response = await fetch(`${apiBaseUrl()}${path}`, {
      headers: { accept: "application/json" },
      ...init,
    });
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
