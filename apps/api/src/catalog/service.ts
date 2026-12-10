import { Prisma, TitleType, type ContentEventType, type PrismaClient } from "@myseries/db";
import {
  TmdbError,
  TmdbNotFoundError,
  type TmdbClient,
  type TmdbMediaType,
  type TmdbMovie,
  type TmdbSearchResult,
  type TmdbTvShow,
  type TmdbWatchProviders,
} from "../tmdb/index.js";
import { detectContentEvents, type TrackedState } from "../tracker/detect.js";
import { formatTitleId, parseTitleId, type PublicTitleId } from "./ids.js";
import { TtlCache } from "./ttl-cache.js";

export const DEFAULT_TITLE_CACHE_TTL_HOURS = 24;

/** Titel existiert weder lokal noch bei TMDB (bzw. ungültige ID). */
export class TitleNotFoundError extends Error {
  override readonly name = "TitleNotFoundError";
}

/** TMDB ist nicht erreichbar oder liefert Unbrauchbares, und es gibt keinen Cache-Eintrag. */
export class CatalogUpstreamError extends Error {
  override readonly name = "CatalogUpstreamError";
}

export interface CatalogSearchItem {
  id: PublicTitleId;
  type: TmdbMediaType;
  tmdbId: number;
  name: string;
  posterPath: string | null;
  releaseDate: string | null;
  overview: string | null;
}

export interface CatalogSearchPage {
  page: number;
  totalPages: number;
  results: CatalogSearchItem[];
}

export interface CatalogEpisode {
  /** Interne ID (Episode.id), u. a. für den Episodenfortschritt (/me/progress). */
  id: string;
  episodeNumber: number;
  name: string;
  overview: string | null;
  airDate: string | null;
  runtime: number | null;
}

export interface CatalogSeason {
  seasonNumber: number;
  name: string;
  overview: string | null;
  airDate: string | null;
  posterPath: string | null;
  episodeCount: number;
  episodes: CatalogEpisode[];
}

export interface CatalogTitle {
  /**
   * Interne Datenbank-ID (Title.id, cuid). Nicht für Titel-Routen verwenden;
   * bleibt aus Kompatibilitätsgründen erhalten.
   */
  id: string;
  /**
   * Öffentliche Titel-ID im Format `{type}-{tmdbId}` (z. B. `movie-603`, `tv-1399`).
   * Diese ID erwarten alle Routen unter `/titles/:id` und die Links der Web-App.
   */
  publicId: PublicTitleId;
  type: TmdbMediaType;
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
  /** Zeitpunkt des letzten Abgleichs mit TMDB (ISO 8601). */
  fetchedAt: string;
  /** Nur bei Serien: Staffeln aufsteigend, Episoden je Staffel aufsteigend. */
  seasons?: CatalogSeason[];
}

export interface CatalogServiceOptions {
  tmdb: TmdbClient;
  prisma: PrismaClient;
  /** Cache-Gültigkeit in Stunden (Default 24). */
  cacheTtlHours?: number;
  /** Uhr, in Tests überschreibbar. */
  now?: () => Date;
  /** Wird bei Stale-Fallback aufgerufen (z. B. für Logging). */
  onStale?: (info: { id: string; error: unknown }) => void;
}

/** TMDB erlaubt höchstens 500 Ergebnisseiten. */
export const MAX_SEARCH_PAGE = 500;

/** «Im Trend»: höchstens so viele Titel, so lange im Speicher gehalten. */
export const TRENDING_LIMIT = 20;
export const TRENDING_CACHE_TTL_MS = 3 * 60 * 60 * 1000;
/** Nach einem TMDB-Fehler frühestens nach dieser Zeit erneut anfragen. */
export const TRENDING_RETRY_MS = 5 * 60 * 1000;

/** «Wo schauen?»: Angebote je Titel so lange im Speicher, höchstens so viele Titel. */
export const WATCH_PROVIDERS_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
export const WATCH_PROVIDERS_CACHE_MAX = 1000;

/** Streaming-, Leih- und Kaufangebote eines Titels (Region der TMDB-Konfiguration). */
export type CatalogWatchProviders = TmdbWatchProviders;

const TITLE_INCLUDE = {
  seasons: {
    orderBy: { seasonNumber: "asc" },
    include: { episodes: { orderBy: { episodeNumber: "asc" } } },
  },
} satisfies Prisma.TitleInclude;

type TitleWithSeasons = Prisma.TitleGetPayload<{ include: typeof TITLE_INCLUDE }>;

/** Ergebnis eines expliziten Syncs (Tracker). */
export interface CatalogSyncResult {
  /** Öffentliche ID des Titels. */
  id: PublicTitleId;
  /** `true`, wenn der Titel neu angelegt wurde. */
  created: boolean;
  /** Neu gespeicherte ContentEvents je Typ (Duplikate nicht mitgezählt). */
  events: Partial<Record<ContentEventType, number>>;
}

interface SaveResult {
  title: TitleWithSeasons;
  created: boolean;
  events: Partial<Record<ContentEventType, number>>;
}

/** Daten für Title, unabhängig vom Medientyp. */
interface TitleData {
  name: string;
  originalName: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  overview: string | null;
  genres: string[];
  releaseDate: Date | null;
  runtime: number | null;
  status: string | null;
  theatricalReleaseDate: Date | null;
  digitalReleaseDate: Date | null;
}

interface SeasonData {
  seasonNumber: number;
  name: string;
  overview: string | null;
  airDate: Date | null;
  posterPath: string | null;
  episodeCount: number;
  /** `false`: Episoden nicht von TMDB geladen, bestehende bleiben unverändert. */
  episodesLoaded: boolean;
  episodes: {
    episodeNumber: number;
    name: string;
    overview: string | null;
    airDate: Date | null;
    runtime: number | null;
  }[];
}

/**
 * Katalog: Suche direkt bei TMDB (nicht persistiert), Detailabruf mit
 * DB-Cache (Title/Season/Episode) und Stale-Fallback bei TMDB-Ausfall.
 */
export class CatalogService {
  private readonly tmdb: TmdbClient;
  private readonly prisma: PrismaClient;
  private readonly ttlMs: number;
  private readonly now: () => Date;
  private readonly onStale: CatalogServiceOptions["onStale"];
  /** Zuletzt geladene Trends; `refreshAt`: ab dann wird TMDB erneut gefragt. */
  private trendingCache: { items: CatalogSearchItem[]; refreshAt: number } | null = null;
  /** Fehlschlag ohne Cache: bis dahin wird TMDB nicht erneut gefragt. */
  private trendingFailedUntil = 0;
  /** Laufende Anfrage, damit gleichzeitige Aufrufe TMDB nur einmal fragen. */
  private trendingInflight: Promise<CatalogSearchItem[]> | null = null;
  private readonly providersCache: TtlCache<CatalogWatchProviders>;
  private readonly providersInflight = new Map<string, Promise<CatalogWatchProviders>>();

  constructor(options: CatalogServiceOptions) {
    this.tmdb = options.tmdb;
    this.prisma = options.prisma;
    this.ttlMs = (options.cacheTtlHours ?? DEFAULT_TITLE_CACHE_TTL_HOURS) * 60 * 60 * 1000;
    this.now = options.now ?? (() => new Date());
    this.onStale = options.onStale;
    this.providersCache = new TtlCache({
      ttlMs: WATCH_PROVIDERS_CACHE_TTL_MS,
      maxEntries: WATCH_PROVIDERS_CACHE_MAX,
      now: () => this.now().getTime(),
    });
  }

  async search(query: string, page = 1): Promise<CatalogSearchPage> {
    let result;
    try {
      result = await this.tmdb.searchMulti(query, page);
    } catch (error) {
      if (error instanceof TmdbError) {
        throw new CatalogUpstreamError("TMDB-Suche fehlgeschlagen", { cause: error });
      }
      throw error;
    }
    return {
      page: result.page,
      totalPages: Math.min(result.totalPages, MAX_SEARCH_PAGE),
      results: result.results.map(toSearchItem),
    };
  }

  /**
   * Angesagte Filme und Serien der Woche (TMDB, höchstens {@link TRENDING_LIMIT}). Bleibt
   * {@link TRENDING_CACHE_TTL_MS} im Speicher. Ist TMDB danach nicht erreichbar, gilt der alte
   * Stand weiter; ohne Stand wirft es {@link CatalogUpstreamError}. Nach einem Fehler wird TMDB
   * frühestens nach {@link TRENDING_RETRY_MS} erneut gefragt.
   */
  async trending(): Promise<CatalogSearchItem[]> {
    const now = this.now().getTime();
    if (this.trendingCache && now < this.trendingCache.refreshAt) {
      return this.trendingCache.items;
    }
    if (!this.trendingCache && now < this.trendingFailedUntil) {
      throw new CatalogUpstreamError("TMDB-Trends zuletzt nicht erreichbar");
    }
    this.trendingInflight ??= this.loadTrending().finally(() => {
      this.trendingInflight = null;
    });
    return this.trendingInflight;
  }

  private async loadTrending(): Promise<CatalogSearchItem[]> {
    try {
      const results = await this.tmdb.getTrending("week");
      const items = results.slice(0, TRENDING_LIMIT).map(toSearchItem);
      this.trendingCache = { items, refreshAt: this.now().getTime() + TRENDING_CACHE_TTL_MS };
      return items;
    } catch (error) {
      if (!(error instanceof TmdbError)) {
        throw error;
      }
      const retryAt = this.now().getTime() + TRENDING_RETRY_MS;
      if (this.trendingCache) {
        this.onStale?.({ id: "trending", error });
        this.trendingCache = { items: this.trendingCache.items, refreshAt: retryAt };
        return this.trendingCache.items;
      }
      this.trendingFailedUntil = retryAt;
      throw new CatalogUpstreamError("TMDB-Trends fehlgeschlagen", { cause: error });
    }
  }

  /**
   * «Wo schauen?»: Angebote eines Titels laut TMDB (Daten von JustWatch), je Titel
   * {@link WATCH_PROVIDERS_CACHE_TTL_MS} im Speicher. Unbekannte Titel: {@link TitleNotFoundError},
   * TMDB nicht erreichbar: {@link CatalogUpstreamError}.
   */
  async watchProviders(id: string): Promise<CatalogWatchProviders> {
    const parsed = parseTitleId(id);
    if (!parsed) {
      throw new TitleNotFoundError(`Ungültige Titel-ID: ${id}`);
    }
    const cached = this.providersCache.get(id);
    if (cached) {
      return cached;
    }
    let pending = this.providersInflight.get(id);
    if (!pending) {
      pending = this.loadWatchProviders(id, parsed.type, parsed.tmdbId).finally(() => {
        this.providersInflight.delete(id);
      });
      this.providersInflight.set(id, pending);
    }
    return pending;
  }

  private async loadWatchProviders(
    id: string,
    type: TmdbMediaType,
    tmdbId: number,
  ): Promise<CatalogWatchProviders> {
    let providers: CatalogWatchProviders;
    try {
      providers = await this.tmdb.getWatchProviders(type, tmdbId);
    } catch (error) {
      if (error instanceof TmdbNotFoundError) {
        throw new TitleNotFoundError(`Titel ${id} bei TMDB nicht gefunden`, { cause: error });
      }
      if (error instanceof TmdbError) {
        throw new CatalogUpstreamError("TMDB-Angebote fehlgeschlagen", { cause: error });
      }
      throw error;
    }
    this.providersCache.set(id, providers);
    return providers;
  }

  async getTitle(id: string): Promise<CatalogTitle> {
    const parsed = parseTitleId(id);
    if (!parsed) {
      throw new TitleNotFoundError(`Ungültige Titel-ID: ${id}`);
    }
    const type = toTitleType(parsed.type);

    const cached = await this.prisma.title.findUnique({
      where: { type_tmdbId: { type, tmdbId: parsed.tmdbId } },
      include: TITLE_INCLUDE,
    });
    if (cached && this.now().getTime() - cached.fetchedAt.getTime() < this.ttlMs) {
      return toCatalogTitle(cached);
    }

    let fresh: { title: TitleData; seasons: SeasonData[] };
    try {
      if (parsed.type === "movie") {
        fresh = fromMovie(await this.tmdb.getMovie(parsed.tmdbId));
      } else if (cached) {
        // Bekannte Staffeln mitgeben: TMDB-Staffeldetails nur, wo sich etwas geändert haben kann.
        // Massgeblich ist die Zahl gespeicherter Episoden, nicht Season.episodeCount: Fehlen
        // Episoden (z. B. weil die Staffeldetails nicht geladen werden konnten), wird die
        // Staffel so beim nächsten Abgleich wieder vollständig geladen.
        const knownSeasons = new Map(
          cached.seasons.map((s) => [s.seasonNumber, s.episodes.length]),
        );
        fresh = fromTv(await this.tmdb.getTv(parsed.tmdbId, { knownSeasons }));
      } else {
        fresh = fromTv(await this.tmdb.getTv(parsed.tmdbId));
      }
    } catch (error) {
      if (error instanceof TmdbNotFoundError) {
        throw new TitleNotFoundError(`Titel ${id} nicht gefunden`, { cause: error });
      }
      if (error instanceof TmdbError) {
        if (cached) {
          this.onStale?.({ id, error });
          return toCatalogTitle(cached);
        }
        throw new CatalogUpstreamError("TMDB nicht erreichbar", { cause: error });
      }
      throw error;
    }

    const saved = await this.save(type, parsed.tmdbId, fresh.title, fresh.seasons);
    return toCatalogTitle(saved.title);
  }

  /**
   * Gleicht einen Titel unabhängig vom Cache mit TMDB ab (Tracker) und setzt
   * dabei fetchedAt/lastCheckedAt. Fehler werden nicht abgefangen: TMDB-Fehler
   * (z. B. TmdbNotFoundError, TmdbUnavailableError nach allen Versuchen) gehen
   * an den Aufrufer.
   */
  async syncTitle(id: string): Promise<CatalogSyncResult> {
    const parsed = parseTitleId(id);
    if (!parsed) {
      throw new TitleNotFoundError(`Ungültige Titel-ID: ${id}`);
    }
    const type = toTitleType(parsed.type);
    let fresh: { title: TitleData; seasons: SeasonData[] };
    if (parsed.type === "movie") {
      fresh = fromMovie(await this.tmdb.getMovie(parsed.tmdbId));
    } else {
      const known = await this.prisma.season.findMany({
        where: { title: { type, tmdbId: parsed.tmdbId } },
        select: { seasonNumber: true, _count: { select: { episodes: true } } },
      });
      // Bekannte Staffeln mitgeben: TMDB-Staffeldetails nur, wo sich etwas geändert haben kann.
      // Wie in getTitle zählen die gespeicherten Episoden, nicht Season.episodeCount.
      fresh = fromTv(
        known.length > 0
          ? await this.tmdb.getTv(parsed.tmdbId, {
              knownSeasons: new Map(known.map((s) => [s.seasonNumber, s._count.episodes])),
            })
          : await this.tmdb.getTv(parsed.tmdbId),
      );
    }
    const saved = await this.save(type, parsed.tmdbId, fresh.title, fresh.seasons);
    return {
      id: formatTitleId(parsed.type, parsed.tmdbId),
      created: saved.created,
      events: saved.events,
    };
  }

  /**
   * Zentraler Sync: schreibt Title, Staffeln und Episoden in einer Transaktion
   * (entfallene werden gelöscht) und speichert die gegenüber dem bisherigen
   * Stand erkannten ContentEvents (dedupliziert über dedupeKey). Die
   * Erstanlage eines Titels erzeugt keine Events.
   *
   * Episoden werden als Massenoperation geschrieben: Der bisherige Stand wird
   * einmal geladen und im Speicher verglichen; neue Episoden per
   * createManyAndReturn (in Blöcken), geänderte per gebündeltem UPDATE,
   * entfallene per deleteMany. Unveränderte Episoden werden nicht angefasst
   * (IDs und damit der Episodenfortschritt bleiben erhalten).
   */
  private async save(
    type: TitleType,
    tmdbId: number,
    data: TitleData,
    seasons: SeasonData[],
  ): Promise<SaveResult> {
    const fetchedAt = this.now();
    return this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.title.findUnique({
          where: { type_tmdbId: { type, tmdbId } },
          include: TITLE_INCLUDE,
        });
        const previous = existing ? trackedFromStored(existing) : null;

        const title = await tx.title.upsert({
          where: { type_tmdbId: { type, tmdbId } },
          create: { type, tmdbId, ...data, fetchedAt, lastCheckedAt: fetchedAt },
          update: { ...data, fetchedAt, lastCheckedAt: fetchedAt },
        });
        const seasonIds = new Map<number, string>();
        const episodeIds = new Map<string, string>();

        await tx.season.deleteMany({
          where: {
            titleId: title.id,
            seasonNumber: { notIn: seasons.map((s) => s.seasonNumber) },
          },
        });

        const storedSeasons = new Map(existing?.seasons.map((s) => [s.seasonNumber, s]) ?? []);
        const toCreate: Prisma.EpisodeCreateManyInput[] = [];
        const toUpdate: EpisodeUpdateRow[] = [];
        const toDelete: string[] = [];
        // Anzahl Episoden, deren ID für ContentEvents bekannt sein soll.
        let expectedIds = 0;

        for (const { episodes, episodesLoaded, ...seasonData } of seasons) {
          const stored = storedSeasons.get(seasonData.seasonNumber);
          // Unveränderte Staffeln nicht schreiben; sonst upsert (statt create), damit ein
          // paralleler Erstabruf derselben Serie nicht an der Unique-Constraint scheitert.
          const seasonId =
            stored && sameSeason(stored, seasonData)
              ? stored.id
              : (
                  await tx.season.upsert({
                    where: {
                      titleId_seasonNumber: {
                        titleId: title.id,
                        seasonNumber: seasonData.seasonNumber,
                      },
                    },
                    create: { titleId: title.id, ...seasonData },
                    update: seasonData,
                  })
                ).id;
          seasonIds.set(seasonData.seasonNumber, seasonId);
          if (!episodesLoaded) {
            // Staffeldetails nicht geladen: bestehende Episoden bleiben unverändert.
            continue;
          }

          const storedEpisodes = new Map(stored?.episodes.map((e) => [e.episodeNumber, e]) ?? []);
          expectedIds += episodes.length;
          for (const episode of episodes) {
            const storedEpisode = storedEpisodes.get(episode.episodeNumber);
            if (!storedEpisode) {
              toCreate.push({ seasonId, ...episode });
              continue;
            }
            storedEpisodes.delete(episode.episodeNumber);
            episodeIds.set(
              episodeKey(seasonData.seasonNumber, episode.episodeNumber),
              storedEpisode.id,
            );
            if (!sameEpisode(storedEpisode, episode)) {
              toUpdate.push({ id: storedEpisode.id, ...episode });
            }
          }
          // Übrig bleiben Episoden, die TMDB nicht mehr liefert.
          for (const removed of storedEpisodes.values()) {
            toDelete.push(removed.id);
          }
        }

        for (const ids of chunk(toDelete, EPISODE_CHUNK_SIZE)) {
          await tx.episode.deleteMany({ where: { id: { in: ids } } });
        }
        for (const rows of chunk(toUpdate, EPISODE_CHUNK_SIZE)) {
          await tx.$executeRaw(updateEpisodesSql(rows));
        }
        const seasonNumberById = new Map([...seasonIds].map(([number, id]) => [id, number]));
        for (const rows of chunk(toCreate, EPISODE_CHUNK_SIZE)) {
          const created = await tx.episode.createManyAndReturn({
            data: rows,
            select: { id: true, seasonId: true, episodeNumber: true },
            // Legt ein paralleler Abruf dieselbe Episode an, gewinnt dessen Zeile.
            skipDuplicates: true,
          });
          // Episoden-IDs für die ContentEvents über (Staffel, Episode) zuordnen.
          for (const episode of created) {
            const seasonNumber = seasonNumberById.get(episode.seasonId);
            if (seasonNumber !== undefined) {
              episodeIds.set(episodeKey(seasonNumber, episode.episodeNumber), episode.id);
            }
          }
        }
        if (toCreate.length > 0 && episodeIds.size < expectedIds) {
          // Übersprungene Duplikate: IDs einmalig nachladen.
          const missing = await tx.episode.findMany({
            where: { season: { titleId: title.id } },
            select: { id: true, seasonId: true, episodeNumber: true },
          });
          for (const episode of missing) {
            const seasonNumber = seasonNumberById.get(episode.seasonId);
            const key =
              seasonNumber === undefined ? null : episodeKey(seasonNumber, episode.episodeNumber);
            if (key !== null && !episodeIds.has(key)) {
              episodeIds.set(key, episode.id);
            }
          }
        }

        const events = detectContentEvents(previous, trackedFromData(type, data, seasons));
        const inserted: Partial<Record<ContentEventType, number>> = {};
        // Je Typ einzeln einfügen, damit die tatsächlich neuen Events pro Typ gezählt werden.
        for (const eventType of new Set(events.map((event) => event.type))) {
          const { count } = await tx.contentEvent.createMany({
            data: events
              .filter((event) => event.type === eventType)
              .map((event) => ({
                ...event,
                titleId: title.id,
                seasonId: event.seasonNumber === null ? null : seasonIds.get(event.seasonNumber),
                episodeId:
                  event.seasonNumber === null || event.episodeNumber === null
                    ? null
                    : episodeIds.get(episodeKey(event.seasonNumber, event.episodeNumber)),
                detectedAt: fetchedAt,
              })),
            skipDuplicates: true,
          });
          if (count > 0) {
            inserted[eventType] = count;
          }
        }

        return {
          title: await tx.title.findUniqueOrThrow({
            where: { id: title.id },
            include: TITLE_INCLUDE,
          }),
          created: existing === null,
          events: inserted,
        };
      },
      // Serien mit vielen Episoden brauchen mehr als den Default von 5 s.
      { timeout: 60_000, maxWait: 10_000 },
    );
  }
}

function toSearchItem(result: TmdbSearchResult): CatalogSearchItem {
  const common = {
    id: formatTitleId(result.mediaType, result.id),
    type: result.mediaType,
    tmdbId: result.id,
    posterPath: result.posterPath,
    overview: result.overview,
  };
  return result.mediaType === "movie"
    ? { ...common, name: result.title, releaseDate: result.releaseDate }
    : { ...common, name: result.name, releaseDate: result.firstAirDate };
}

function toTitleType(type: TmdbMediaType): TitleType {
  return type === "movie" ? TitleType.MOVIE : TitleType.TV;
}

function fromTitleType(type: TitleType): TmdbMediaType {
  return type === TitleType.MOVIE ? "movie" : "tv";
}

function fromMovie(movie: TmdbMovie): { title: TitleData; seasons: SeasonData[] } {
  return {
    title: {
      name: movie.title,
      originalName: movie.originalTitle,
      posterPath: movie.posterPath,
      backdropPath: movie.backdropPath,
      overview: movie.overview,
      genres: movie.genres.map((g) => g.name),
      releaseDate: parseDate(movie.releaseDate),
      runtime: movie.runtime,
      status: movie.status,
      theatricalReleaseDate: parseDate(movie.theatricalReleaseDate),
      digitalReleaseDate: parseDate(movie.digitalReleaseDate),
    },
    seasons: [],
  };
}

function fromTv(show: TmdbTvShow): { title: TitleData; seasons: SeasonData[] } {
  // Doppelte Nummern (unerwartet) würden die Unique-Constraints verletzen: letzte gewinnt.
  const seasons = new Map<number, SeasonData>();
  for (const season of show.seasons) {
    const episodes = new Map<number, SeasonData["episodes"][number]>();
    for (const episode of season.episodes) {
      episodes.set(episode.episodeNumber, {
        episodeNumber: episode.episodeNumber,
        name: episode.name ?? `Episode ${episode.episodeNumber}`,
        overview: episode.overview,
        airDate: parseDate(episode.airDate),
        // Spalte ist INTEGER; TMDB liefert vereinzelt Kommazahlen.
        runtime: episode.runtime === null ? null : Math.round(episode.runtime),
      });
    }
    seasons.set(season.seasonNumber, {
      seasonNumber: season.seasonNumber,
      name: season.name ?? `Staffel ${season.seasonNumber}`,
      overview: season.overview,
      airDate: parseDate(season.airDate),
      posterPath: season.posterPath,
      episodeCount: season.episodeCount,
      episodesLoaded: season.episodesLoaded,
      episodes: [...episodes.values()],
    });
  }
  return {
    title: {
      name: show.name,
      originalName: show.originalName,
      posterPath: show.posterPath,
      backdropPath: show.backdropPath,
      overview: show.overview,
      genres: show.genres.map((g) => g.name),
      releaseDate: parseDate(show.firstAirDate),
      runtime: null,
      status: show.status,
      theatricalReleaseDate: null,
      digitalReleaseDate: null,
    },
    seasons: [...seasons.values()],
  };
}

function episodeKey(seasonNumber: number, episodeNumber: number): string {
  return `${seasonNumber}:${episodeNumber}`;
}

/** Zeilen je Massenoperation (createMany, UPDATE, deleteMany). */
const EPISODE_CHUNK_SIZE = 500;

type EpisodeData = SeasonData["episodes"][number];
type EpisodeUpdateRow = EpisodeData & { id: string };
type StoredSeason = TitleWithSeasons["seasons"][number];
type StoredEpisode = StoredSeason["episodes"][number];

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function sameDate(a: Date | null, b: Date | null): boolean {
  return a === null || b === null ? a === b : a.getTime() === b.getTime();
}

function sameSeason(stored: StoredSeason, next: Omit<SeasonData, "episodes" | "episodesLoaded">) {
  return (
    stored.name === next.name &&
    stored.overview === next.overview &&
    sameDate(stored.airDate, next.airDate) &&
    stored.posterPath === next.posterPath &&
    stored.episodeCount === next.episodeCount
  );
}

function sameEpisode(stored: StoredEpisode, next: EpisodeData): boolean {
  return (
    stored.name === next.name &&
    stored.overview === next.overview &&
    sameDate(stored.airDate, next.airDate) &&
    stored.runtime === next.runtime
  );
}

/**
 * Ein UPDATE für viele Episoden (UPDATE ... FROM VALUES). Datumswerte gehen als
 * Text ohne Zonenangabe an Postgres (siehe {@link toPgTimestamp}).
 */
function updateEpisodesSql(rows: EpisodeUpdateRow[]): Prisma.Sql {
  const values = Prisma.join(
    rows.map(
      (row) =>
        Prisma.sql`(${row.id}::text, ${row.name}::text, ${row.overview}::text, ${toPgTimestamp(
          row.airDate,
        )}::timestamp(3), ${row.runtime}::integer)`,
    ),
  );
  return Prisma.sql`
    UPDATE "Episode" AS e
    SET "name" = v."name", "overview" = v."overview", "airDate" = v."airDate", "runtime" = v."runtime"
    FROM (VALUES ${values}) AS v("id", "name", "overview", "airDate", "runtime")
    WHERE e."id" = v."id"`;
}

/**
 * Date als TIMESTAMP(3)-Literal in UTC ohne Zonenangabe («2024-01-31 00:00:00.000»),
 * so wie Prisma DateTime-Spalten speichert. Der Cast hängt damit weder von der
 * Session-Zeitzone ab noch davon, wie Postgres eine Zonenangabe behandelt.
 */
export function toPgTimestamp(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 23).replace("T", " ") : null;
}

/** Bisheriger Stand aus der DB für die Event-Erkennung. */
function trackedFromStored(title: TitleWithSeasons): TrackedState {
  if (title.type === TitleType.MOVIE) {
    return {
      type: "movie",
      theatricalReleaseDate: title.theatricalReleaseDate,
      digitalReleaseDate: title.digitalReleaseDate,
    };
  }
  return {
    type: "tv",
    seasons: title.seasons.map((season) => ({
      seasonNumber: season.seasonNumber,
      airDate: season.airDate,
      episodes: season.episodes.map((episode) => ({
        episodeNumber: episode.episodeNumber,
        airDate: episode.airDate,
      })),
    })),
  };
}

/** Neuer Stand von TMDB für die Event-Erkennung. */
function trackedFromData(type: TitleType, data: TitleData, seasons: SeasonData[]): TrackedState {
  if (type === TitleType.MOVIE) {
    return {
      type: "movie",
      theatricalReleaseDate: data.theatricalReleaseDate,
      digitalReleaseDate: data.digitalReleaseDate,
    };
  }
  return {
    type: "tv",
    seasons: seasons.map((season) => ({
      seasonNumber: season.seasonNumber,
      airDate: season.airDate,
      episodesLoaded: season.episodesLoaded,
      episodes: season.episodes.map((episode) => ({
        episodeNumber: episode.episodeNumber,
        airDate: episode.airDate,
      })),
    })),
  };
}

/** YYYY-MM-DD -> Date (UTC Mitternacht); ungültig -> null. */
function parseDate(value: string | null): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function toCatalogTitle(title: TitleWithSeasons): CatalogTitle {
  const type = fromTitleType(title.type);
  const result: CatalogTitle = {
    id: title.id,
    publicId: formatTitleId(type, title.tmdbId),
    type,
    tmdbId: title.tmdbId,
    name: title.name,
    originalName: title.originalName,
    posterPath: title.posterPath,
    backdropPath: title.backdropPath,
    overview: title.overview,
    genres: title.genres,
    releaseDate: formatDate(title.releaseDate),
    runtime: title.runtime,
    status: title.status,
    fetchedAt: title.fetchedAt.toISOString(),
  };
  if (type === "tv") {
    result.seasons = title.seasons.map((season) => ({
      seasonNumber: season.seasonNumber,
      name: season.name,
      overview: season.overview,
      airDate: formatDate(season.airDate),
      posterPath: season.posterPath,
      episodeCount: season.episodeCount,
      episodes: season.episodes.map((episode) => ({
        id: episode.id,
        episodeNumber: episode.episodeNumber,
        name: episode.name,
        overview: episode.overview,
        airDate: formatDate(episode.airDate),
        runtime: episode.runtime,
      })),
    }));
  }
  return result;
}
