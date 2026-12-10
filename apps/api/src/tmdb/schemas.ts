import { z } from "zod";
import type {
  TmdbEpisode,
  TmdbGenre,
  TmdbMovie,
  TmdbSearchMovieResult,
  TmdbSearchTvResult,
  TmdbSeason,
  TmdbTvShow,
  TmdbWatchProvider,
} from "./types.js";

/**
 * zod-Schemas für die Rohantworten von TMDB (snake_case) samt Abbildung auf die DTOs.
 * Optionale Felder sind bewusst grosszügig (`nullish`), da TMDB sie je nach Eintrag weglässt.
 */

const optionalText = z
  .string()
  .nullish()
  .transform((value) => (value ? value : null));
const optionalNumber = z
  .number()
  .nullish()
  .transform((value) => value ?? null);
const id = z.number().int();

const genreSchema = z
  .object({ id, name: z.string() })
  .transform((raw): TmdbGenre => ({ id: raw.id, name: raw.name }));
const genres = z
  .array(genreSchema)
  .nullish()
  .transform((value) => value ?? []);

export const searchMovieSchema = z
  .object({
    media_type: z.literal("movie"),
    id,
    title: z.string(),
    original_title: optionalText,
    overview: optionalText,
    poster_path: optionalText,
    backdrop_path: optionalText,
    release_date: optionalText,
    popularity: optionalNumber,
    vote_average: optionalNumber,
  })
  .transform((raw): TmdbSearchMovieResult => ({
    mediaType: "movie",
    id: raw.id,
    title: raw.title,
    originalTitle: raw.original_title,
    overview: raw.overview,
    posterPath: raw.poster_path,
    backdropPath: raw.backdrop_path,
    releaseDate: raw.release_date,
    popularity: raw.popularity,
    voteAverage: raw.vote_average,
  }));

export const searchTvSchema = z
  .object({
    media_type: z.literal("tv"),
    id,
    name: z.string(),
    original_name: optionalText,
    overview: optionalText,
    poster_path: optionalText,
    backdrop_path: optionalText,
    first_air_date: optionalText,
    popularity: optionalNumber,
    vote_average: optionalNumber,
  })
  .transform((raw): TmdbSearchTvResult => ({
    mediaType: "tv",
    id: raw.id,
    name: raw.name,
    originalName: raw.original_name,
    overview: raw.overview,
    posterPath: raw.poster_path,
    backdropPath: raw.backdrop_path,
    firstAirDate: raw.first_air_date,
    popularity: raw.popularity,
    voteAverage: raw.vote_average,
  }));

/** Seite der Multi-Suche; die einzelnen Treffer werden erst nach dem Filtern geprüft. */
export const searchPageSchema = z.object({
  page: z.number().int(),
  total_pages: z.number().int(),
  total_results: z.number().int(),
  results: z.array(z.looseObject({ media_type: z.string().optional() })),
});

/** Ein Eintrag aus `release_dates.results[].release_dates` (unbrauchbare werden verworfen). */
const releaseDateEntrySchema = z.looseObject({
  release_date: z.string().nullish(),
  type: z.number().int().nullish(),
});

/** `append_to_response=release_dates`: Termine je Land (ISO 3166-1). */
const releaseDatesSchema = z
  .looseObject({
    results: z
      .array(
        z.looseObject({
          iso_3166_1: z.string(),
          release_dates: z
            .array(releaseDateEntrySchema)
            .nullish()
            .transform((value) => value ?? []),
        }),
      )
      .nullish()
      .transform((value) => value ?? []),
  })
  .nullish()
  .transform((value) => value?.results ?? []);
export type RawReleaseDates = z.output<typeof releaseDatesSchema>;

export const movieSchema = z.object({
  id,
  title: z.string(),
  original_title: optionalText,
  overview: optionalText,
  poster_path: optionalText,
  backdrop_path: optionalText,
  release_date: optionalText,
  runtime: optionalNumber,
  status: optionalText,
  imdb_id: optionalText,
  genres,
  release_dates: releaseDatesSchema,
});
export type RawMovie = z.output<typeof movieSchema>;

/** TMDB-Release-Typen (https://developer.themoviedb.org/reference/movie-release-dates). */
export const RELEASE_TYPE_THEATRICAL_LIMITED = 2;
export const RELEASE_TYPE_THEATRICAL = 3;
export const RELEASE_TYPE_DIGITAL = 4;

/** Fallback-Regionen, falls die konfigurierte Region keinen passenden Termin hat. */
export const RELEASE_FALLBACK_REGIONS = ["DE", "US"] as const;

/**
 * Wählt den frühesten Termin der bevorzugten Typen: Pro Region (konfigurierte
 * zuerst, dann Fallbacks) wird jeder Typ in `typePriority` der Reihe nach
 * geprüft; die erste Region mit Treffer gewinnt. Ergebnis als YYYY-MM-DD.
 */
export function pickReleaseDate(
  results: RawReleaseDates,
  region: string,
  typePriority: readonly number[],
): string | null {
  const regions = [region, ...RELEASE_FALLBACK_REGIONS.filter((r) => r !== region)];
  for (const country of regions) {
    const entry = results.find((r) => r.iso_3166_1.toUpperCase() === country);
    if (!entry) {
      continue;
    }
    for (const type of typePriority) {
      const dates = entry.release_dates
        .filter((d) => d.type === type)
        .map((d) => d.release_date?.slice(0, 10) ?? "")
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort();
      if (dates[0]) {
        return dates[0];
      }
    }
  }
  return null;
}

export function movieFromRaw(raw: RawMovie, region: string): TmdbMovie {
  return {
    id: raw.id,
    title: raw.title,
    originalTitle: raw.original_title,
    overview: raw.overview,
    posterPath: raw.poster_path,
    backdropPath: raw.backdrop_path,
    releaseDate: raw.release_date,
    runtime: raw.runtime,
    status: raw.status,
    imdbId: raw.imdb_id,
    genres: raw.genres,
    theatricalReleaseDate: pickReleaseDate(raw.release_dates, region, [
      RELEASE_TYPE_THEATRICAL,
      RELEASE_TYPE_THEATRICAL_LIMITED,
    ]),
    digitalReleaseDate: pickReleaseDate(raw.release_dates, region, [RELEASE_TYPE_DIGITAL]),
  };
}

export const episodeSchema = z
  .object({
    id,
    season_number: z.number().int(),
    episode_number: z.number().int(),
    name: optionalText,
    overview: optionalText,
    air_date: optionalText,
    runtime: optionalNumber,
    still_path: optionalText,
  })
  .transform((raw): TmdbEpisode => ({
    id: raw.id,
    seasonNumber: raw.season_number,
    episodeNumber: raw.episode_number,
    name: raw.name,
    overview: raw.overview,
    airDate: raw.air_date,
    runtime: raw.runtime,
    stillPath: raw.still_path,
  }));

/** Staffel-Eintrag aus `seasons` der Serien-Antwort (ohne Episoden). */
const seasonSummarySchema = z.object({
  id,
  season_number: z.number().int(),
  name: optionalText,
  overview: optionalText,
  air_date: optionalText,
  poster_path: optionalText,
  episode_count: optionalNumber,
});
export type RawSeasonSummary = z.infer<typeof seasonSummarySchema>;

/**
 * Staffel-Details aus `append_to_response=season/N`. Die `id` ist hier bewusst
 * tolerant: TMDB liefert sie in dieser Antwort nicht (mehr) zuverlässig als Zahl,
 * und sie wird nicht gespeichert. Eine fehlende ID darf die Episoden nicht verwerfen.
 */
export const seasonDetailsSchema = z
  .object({
    id: z
      .unknown()
      .optional()
      .transform((value) => (Number.isSafeInteger(value) ? (value as number) : null)),
    season_number: z.number().int(),
    name: optionalText,
    overview: optionalText,
    air_date: optionalText,
    poster_path: optionalText,
    episodes: z
      .array(episodeSchema)
      .nullish()
      .transform((value) => value ?? []),
  })
  .transform((raw): TmdbSeason => ({
    id: raw.id,
    seasonNumber: raw.season_number,
    name: raw.name,
    overview: raw.overview,
    airDate: raw.air_date,
    posterPath: raw.poster_path,
    episodeCount: raw.episodes.length,
    episodes: raw.episodes,
    episodesLoaded: true,
  }));

export function seasonFromSummary(raw: RawSeasonSummary): TmdbSeason {
  return {
    id: raw.id,
    seasonNumber: raw.season_number,
    name: raw.name,
    overview: raw.overview,
    airDate: raw.air_date,
    posterPath: raw.poster_path,
    episodeCount: raw.episode_count ?? 0,
    episodes: [],
    episodesLoaded: false,
  };
}

export const tvSchema = z.object({
  id,
  name: z.string(),
  original_name: optionalText,
  overview: optionalText,
  poster_path: optionalText,
  backdrop_path: optionalText,
  first_air_date: optionalText,
  last_air_date: optionalText,
  status: optionalText,
  in_production: z
    .boolean()
    .nullish()
    .transform((value) => value ?? false),
  number_of_seasons: z
    .number()
    .int()
    .nullish()
    .transform((value) => value ?? 0),
  number_of_episodes: z
    .number()
    .int()
    .nullish()
    .transform((value) => value ?? 0),
  genres,
  next_episode_to_air: episodeSchema.nullish().transform((value) => value ?? null),
  seasons: z
    .array(seasonSummarySchema)
    .nullish()
    .transform((value) => value ?? []),
});
export type RawTv = z.infer<typeof tvSchema>;

export function tvFromRaw(raw: RawTv, seasons: TmdbSeason[]): TmdbTvShow {
  return {
    id: raw.id,
    name: raw.name,
    originalName: raw.original_name,
    overview: raw.overview,
    posterPath: raw.poster_path,
    backdropPath: raw.backdrop_path,
    firstAirDate: raw.first_air_date,
    lastAirDate: raw.last_air_date,
    status: raw.status,
    inProduction: raw.in_production,
    numberOfSeasons: raw.number_of_seasons,
    numberOfEpisodes: raw.number_of_episodes,
    genres: raw.genres,
    nextEpisodeToAir: raw.next_episode_to_air,
    seasons,
  };
}

/** Ein Anbieter aus `watch/providers`; unbrauchbare Einträge (ohne Namen) werden verworfen. */
const watchProviderSchema = z.looseObject({
  provider_id: id,
  provider_name: z.string().min(1),
  logo_path: optionalText,
  display_priority: z.number().nullish(),
});

/** Anbieter-Liste einer Angebotsart, nach `display_priority` sortiert und ohne Duplikate. */
const watchProviderList = z
  .array(z.unknown())
  .nullish()
  .transform((items): TmdbWatchProvider[] => {
    const parsed = (items ?? [])
      .map((item) => watchProviderSchema.safeParse(item))
      .filter((result) => result.success)
      .map((result) => result.data)
      .sort(
        (a, b) =>
          (a.display_priority ?? Number.MAX_SAFE_INTEGER) -
          (b.display_priority ?? Number.MAX_SAFE_INTEGER),
      );
    const seen = new Set<number>();
    const providers: TmdbWatchProvider[] = [];
    for (const raw of parsed) {
      if (!seen.has(raw.provider_id)) {
        seen.add(raw.provider_id);
        providers.push({ id: raw.provider_id, name: raw.provider_name, logoPath: raw.logo_path });
      }
    }
    return providers;
  });

/** Angebote einer Region in `watch/providers`. */
export const watchProviderRegionSchema = z.looseObject({
  link: optionalText,
  flatrate: watchProviderList,
  free: watchProviderList,
  ads: watchProviderList,
  rent: watchProviderList,
  buy: watchProviderList,
});

/** Antwort von `/movie/{id}/watch/providers` bzw. `/tv/{id}/watch/providers`. */
export const watchProvidersSchema = z.looseObject({
  results: z.record(z.string(), z.unknown()).nullish(),
});
