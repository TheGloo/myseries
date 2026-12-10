import type { z } from "zod";
import type { Env } from "../env.js";
import { TmdbAuthError, TmdbError, TmdbNotFoundError, TmdbUnavailableError } from "./errors.js";
import { ConcurrencyLimiter } from "./limiter.js";
import {
  movieFromRaw,
  movieSchema,
  type RawTv,
  searchMovieSchema,
  searchPageSchema,
  searchTvSchema,
  seasonDetailsSchema,
  seasonFromSummary,
  tvFromRaw,
  tvSchema,
  watchProviderRegionSchema,
  watchProvidersSchema,
} from "./schemas.js";
import type {
  TmdbClient,
  TmdbGetTvOptions,
  TmdbMovie,
  TmdbSearchPage,
  TmdbSearchResult,
  TmdbSeason,
  TmdbMediaType,
  TmdbTrendingWindow,
  TmdbTvShow,
  TmdbWatchProviders,
} from "./types.js";

export const TMDB_DEFAULT_BASE_URL = "https://api.themoviedb.org/3";
export const TMDB_DEFAULT_LANGUAGE = "de-DE";
/** Region für Kino- und Digitaltermine (ISO 3166-1), Fallback DE, dann US. */
export const TMDB_DEFAULT_REGION = "CH";
export const TMDB_DEFAULT_TIMEOUT_MS = 10_000;
export const TMDB_DEFAULT_MAX_CONCURRENCY = 10;
export const TMDB_DEFAULT_MAX_ATTEMPTS = 3;
/** TMDB erlaubt höchstens 20 Einträge in `append_to_response`. */
export const TMDB_MAX_APPEND_ITEMS = 20;
/** TMDB liefert bei der Suche höchstens 500 Seiten. */
const TMDB_MAX_SEARCH_PAGE = 500;

export interface TmdbClientOptions {
  /** v3-API-Key (als `api_key`-Parameter) oder v4-Read-Access-Token (JWT, als Bearer-Header). */
  apiKey: string;
  /** Sprache der Inhalte, Default `de-DE`. */
  language?: string;
  /** Region (ISO 3166-1) für Kino- und Digitaltermine, Default `CH`. */
  region?: string;
  baseUrl?: string;
  /** Timeout pro Versuch in Millisekunden, Default 10 s. */
  timeoutMs?: number;
  /** Maximal gleichzeitige Requests, Default 10. */
  maxConcurrency?: number;
  /** Maximale Anzahl Versuche pro Request (inkl. erstem), Default 3. */
  maxAttempts?: number;
  /** Basis für den exponentiellen Backoff (Versuch n wartet base * 2^(n-1)), Default 500 ms. */
  baseBackoffMs?: number;
  /** Obergrenze für die Wartezeit aus `Retry-After`, Default 30 s. */
  maxRetryAfterMs?: number;
  /** Injizierbares fetch (Tests). */
  fetch?: typeof fetch;
  /** Injizierbares Warten zwischen Versuchen (Tests). */
  sleep?: (ms: number) => Promise<void>;
  /** Aktuelle Zeit in ms (für `Retry-After` als HTTP-Datum), Default `Date.now`. */
  now?: () => number;
  /**
   * Wird aufgerufen, wenn die Details einer Staffel nicht zum Schema passen. Die
   * Staffel wird dann ohne Episoden übernommen (`episodesLoaded: false`), statt
   * die ganze Serie abzubrechen. `issues` enthält nur Feldpfade und Fehlerart,
   * keine Werte aus der Antwort.
   */
  onInvalidSeason?: (info: { path: string; issues: string[] }) => void;
}

type QueryParams = Record<string, string | number | undefined>;

/** Ergebnis eines einzelnen Versuchs, das einen erneuten Versuch erlaubt. */
interface RetryableFailure {
  error: TmdbUnavailableError;
  retryAfterMs?: number;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** TMDB-Client auf Basis von nativem fetch mit Timeout, Concurrency-Limit und Retry. */
export class HttpTmdbClient implements TmdbClient {
  private readonly apiKey: string;
  private readonly useBearer: boolean;
  private readonly language: string;
  private readonly region: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxAttempts: number;
  private readonly baseBackoffMs: number;
  private readonly maxRetryAfterMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly limiter: ConcurrencyLimiter;
  private readonly onInvalidSeason: TmdbClientOptions["onInvalidSeason"];

  constructor(options: TmdbClientOptions) {
    const apiKey = options.apiKey.trim();
    if (apiKey === "") {
      throw new TmdbAuthError("TMDB-API-Key fehlt");
    }
    this.apiKey = apiKey;
    this.useBearer = apiKey.startsWith("eyJ");
    this.language = options.language ?? TMDB_DEFAULT_LANGUAGE;
    this.region = (options.region ?? TMDB_DEFAULT_REGION).toUpperCase();
    this.baseUrl = (options.baseUrl ?? TMDB_DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? TMDB_DEFAULT_TIMEOUT_MS;
    this.maxAttempts = Math.max(1, options.maxAttempts ?? TMDB_DEFAULT_MAX_ATTEMPTS);
    this.baseBackoffMs = options.baseBackoffMs ?? 500;
    this.maxRetryAfterMs = options.maxRetryAfterMs ?? 30_000;
    this.fetchFn = options.fetch ?? globalThis.fetch;
    this.sleep = options.sleep ?? defaultSleep;
    this.now = options.now ?? Date.now;
    this.limiter = new ConcurrencyLimiter(options.maxConcurrency ?? TMDB_DEFAULT_MAX_CONCURRENCY);
    this.onInvalidSeason = options.onInvalidSeason;
  }

  async searchMulti(query: string, page = 1): Promise<TmdbSearchPage> {
    if (!Number.isInteger(page) || page < 1 || page > TMDB_MAX_SEARCH_PAGE) {
      throw new TmdbError(`Ungültige Seite: muss zwischen 1 und ${TMDB_MAX_SEARCH_PAGE} liegen`);
    }
    const trimmed = query.trim();
    if (trimmed === "") {
      return { page, totalPages: 0, totalResults: 0, results: [] };
    }

    const path = "/search/multi";
    const raw = parse(
      searchPageSchema,
      await this.request(path, { query: trimmed, page, include_adult: "false" }),
      path,
    );
    return {
      page: raw.page,
      totalPages: raw.total_pages,
      totalResults: raw.total_results,
      results: mediaResults(raw.results, path),
    };
  }

  async getTrending(window: TmdbTrendingWindow = "week"): Promise<TmdbSearchResult[]> {
    const path = `/trending/all/${window}`;
    const raw = parse(searchPageSchema, await this.request(path), path);
    return mediaResults(raw.results, path);
  }

  async getWatchProviders(type: TmdbMediaType, id: number): Promise<TmdbWatchProviders> {
    assertId(id);
    const path = `/${type}/${id}/watch/providers`;
    const raw = parse(watchProvidersSchema, await this.request(path), path);
    const region = parse(watchProviderRegionSchema, raw.results?.[this.region] ?? {}, path);
    return {
      region: this.region,
      link: region.link,
      flatrate: region.flatrate,
      free: region.free,
      ads: region.ads,
      rent: region.rent,
      buy: region.buy,
    };
  }

  async getMovie(id: number): Promise<TmdbMovie> {
    assertId(id);
    const path = `/movie/${id}`;
    const raw = parse(
      movieSchema,
      await this.request(path, { append_to_response: "release_dates" }),
      path,
    );
    return movieFromRaw(raw, this.region);
  }

  async getTv(id: number, options: TmdbGetTvOptions = {}): Promise<TmdbTvShow> {
    assertId(id);
    const path = `/tv/${id}`;
    const base = parse(tvSchema, await this.request(path), path);

    const seasonNumbers = seasonsToLoad(base, options.knownSeasons);
    const blocks = chunk(seasonNumbers, TMDB_MAX_APPEND_ITEMS);
    const blockResponses = await Promise.all(
      blocks.map((block) =>
        this.request(path, {
          append_to_response: block.map((n) => `season/${n}`).join(","),
        }),
      ),
    );

    const details = new Map<number, TmdbSeason>();
    blocks.forEach((block, index) => {
      const response = blockResponses[index];
      if (!isRecord(response)) {
        throw new TmdbError(`Unerwartete Antwort von TMDB für ${path}`);
      }
      for (const n of block) {
        const rawSeason = response[`season/${n}`];
        if (rawSeason === undefined || rawSeason === null) {
          continue;
        }
        const result = seasonDetailsSchema.safeParse(rawSeason);
        if (result.success) {
          details.set(n, result.data);
        } else {
          // Eine unpassende Staffel (oft Staffel 0, «Specials») soll nicht die ganze
          // Serie unbrauchbar machen: Sie fällt unten auf die Zusammenfassung zurück.
          this.onInvalidSeason?.({
            path: `${path}/season/${n}`,
            issues: describeIssues(result.error),
          });
        }
      }
    });

    const seasons = base.seasons.map(
      (summary) => details.get(summary.season_number) ?? seasonFromSummary(summary),
    );
    return tvFromRaw(base, seasons);
  }

  /** Führt einen GET-Request mit Retry aus und liefert das geparste JSON. */
  private async request(path: string, params: QueryParams = {}): Promise<unknown> {
    const url = this.buildUrl(path, params);
    let lastFailure: RetryableFailure | undefined;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      // Das Limit gilt pro Versuch: während des Backoffs ist der Slot frei.
      const outcome = await this.limiter.run(() => this.attempt(url, path));
      if (outcome.kind === "success") {
        return outcome.data;
      }
      lastFailure = outcome.failure;
      if (attempt < this.maxAttempts) {
        await this.sleep(lastFailure.retryAfterMs ?? this.baseBackoffMs * 2 ** (attempt - 1));
      }
    }

    const error = lastFailure?.error;
    throw new TmdbUnavailableError(
      `${error?.message ?? "TMDB nicht erreichbar"} (nach ${this.maxAttempts} Versuchen)`,
      error?.status,
    );
  }

  private async attempt(
    url: URL,
    path: string,
  ): Promise<{ kind: "success"; data: unknown } | { kind: "retry"; failure: RetryableFailure }> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    try {
      const headers: Record<string, string> = { accept: "application/json" };
      if (this.useBearer) {
        headers.authorization = `Bearer ${this.apiKey}`;
      }
      const response = await this.fetchFn(url, { headers, signal: controller.signal });
      const { status } = response;

      if (response.ok) {
        try {
          return { kind: "success", data: await response.json() };
        } catch (error) {
          if (timedOut || controller.signal.aborted) {
            throw error;
          }
          throw new TmdbError(`Ungültiges JSON von TMDB für ${path}`, status);
        }
      }

      await response.body?.cancel().catch(() => undefined);
      if (status === 404) {
        throw new TmdbNotFoundError(`TMDB: ${path} nicht gefunden`, status);
      }
      if (status === 401 || status === 403) {
        throw new TmdbAuthError(
          `TMDB lehnt den API-Key ab (Status ${status}); TMDB_API_KEY prüfen`,
          status,
        );
      }
      if (status === 429 || status >= 500) {
        return {
          kind: "retry",
          failure: {
            error: new TmdbUnavailableError(
              `TMDB antwortet für ${path} mit Status ${status}`,
              status,
            ),
            retryAfterMs: this.parseRetryAfter(response.headers.get("retry-after")),
          },
        };
      }
      throw new TmdbError(`TMDB antwortet für ${path} mit unerwartetem Status ${status}`, status);
    } catch (error) {
      if (error instanceof TmdbError) {
        throw error;
      }
      const message = timedOut
        ? `Timeout nach ${this.timeoutMs} ms für ${path}`
        : `Netzwerkfehler für ${path}: ${this.redact(errorMessage(error))}`;
      return { kind: "retry", failure: { error: new TmdbUnavailableError(message) } };
    } finally {
      clearTimeout(timer);
    }
  }

  /** `Retry-After` als Sekunden oder HTTP-Datum, begrenzt auf `maxRetryAfterMs`. */
  private parseRetryAfter(header: string | null): number | undefined {
    if (header === null || header.trim() === "") {
      return undefined;
    }
    const trimmed = header.trim();
    let ms: number;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      ms = Number(trimmed) * 1000;
    } else {
      const date = Date.parse(trimmed);
      if (Number.isNaN(date)) {
        return undefined;
      }
      ms = date - this.now();
    }
    return Math.min(Math.max(0, Math.ceil(ms)), this.maxRetryAfterMs);
  }

  private buildUrl(path: string, params: QueryParams): URL {
    const url = new URL(`${this.baseUrl}${path}`);
    url.searchParams.set("language", this.language);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }
    if (!this.useBearer) {
      url.searchParams.set("api_key", this.apiKey);
    }
    return url;
  }

  /** Entfernt den API-Key aus fremden Fehlermeldungen (z. B. von fetch). */
  private redact(text: string): string {
    return text.split(this.apiKey).join("[redacted]");
  }
}

export function createTmdbClient(options: TmdbClientOptions): TmdbClient {
  return new HttpTmdbClient(options);
}

/**
 * Erstellt den Client aus der validierten Umgebung. Ohne TMDB_API_KEY (nur in
 * Tests erlaubt) schlägt der Aufruf mit einer klaren Meldung fehl.
 */
export function createTmdbClientFromEnv(
  env: Pick<Env, "TMDB_API_KEY" | "TMDB_LANGUAGE" | "TMDB_REGION">,
  overrides: Partial<Omit<TmdbClientOptions, "apiKey" | "language" | "region">> = {},
): TmdbClient {
  if (!env.TMDB_API_KEY) {
    throw new TmdbAuthError("TMDB_API_KEY ist nicht gesetzt");
  }
  return new HttpTmdbClient({
    ...overrides,
    apiKey: env.TMDB_API_KEY,
    language: env.TMDB_LANGUAGE,
    region: env.TMDB_REGION,
  });
}

/**
 * Staffeln, deren Details (Episoden) geladen werden: ohne bekannten Stand alle,
 * sonst neue Staffeln, Staffeln mit geänderter Episodenzahl, die letzte
 * (höchste Nummer) und die laufende Staffel (nächste Episode).
 */
function seasonsToLoad(base: RawTv, known: ReadonlyMap<number, number> | undefined): number[] {
  const all = base.seasons.map((season) => season.season_number);
  if (!known) {
    return all;
  }
  const last = all.length > 0 ? Math.max(...all) : undefined;
  const running = base.next_episode_to_air?.seasonNumber;
  return base.seasons
    .filter((season) => {
      const n = season.season_number;
      const knownCount = known.get(n);
      return (
        knownCount === undefined ||
        knownCount !== (season.episode_count ?? 0) ||
        n === last ||
        n === running
      );
    })
    .map((season) => season.season_number);
}

/** Filme und Serien aus einer Trefferliste; Personen (und unbekannte Typen) werden verworfen. */
function mediaResults(
  items: z.infer<typeof searchPageSchema>["results"],
  path: string,
): TmdbSearchResult[] {
  const results: TmdbSearchResult[] = [];
  for (const item of items) {
    if (item.media_type === "movie") {
      results.push(parse(searchMovieSchema, item, path));
    } else if (item.media_type === "tv") {
      results.push(parse(searchTvSchema, item, path));
    }
  }
  return results;
}

function parse<S extends z.ZodType>(schema: S, data: unknown, path: string): z.output<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new TmdbError(
      `Unerwartete Antwort von TMDB für ${path} (${describeIssues(result.error).join("; ")})`,
    );
  }
  return result.data;
}

/** Höchstens so viele Schema-Abweichungen werden gemeldet. */
const MAX_REPORTED_ISSUES = 5;

/**
 * Schema-Abweichungen als «Pfad: Fehlerart», z. B. `episodes.3.episode_number:
 * invalid_type (expected number)`. Bewusst ohne Werte aus der Antwort.
 */
export function describeIssues(error: z.ZodError): string[] {
  const described = error.issues.slice(0, MAX_REPORTED_ISSUES).map((issue) => {
    const where = issue.path.length > 0 ? issue.path.map(String).join(".") : "(root)";
    const expected =
      "expected" in issue && typeof issue.expected === "string"
        ? ` (expected ${issue.expected})`
        : "";
    return `${where}: ${issue.code}${expected}`;
  });
  const more = error.issues.length - described.length;
  return more > 0 ? [...described, `… und ${more} weitere`] : described;
}

function assertId(id: number): void {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new TmdbError("Ungültige TMDB-ID: muss eine positive ganze Zahl sein");
  }
}

function chunk<T>(items: T[], size: number): T[][] {
  const blocks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    blocks.push(items.slice(i, i + size));
  }
  return blocks;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
