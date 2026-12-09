import { z } from "zod";
import type {
  TmdbEpisode,
  TmdbGenre,
  TmdbMovie,
  TmdbSearchMovieResult,
  TmdbSearchTvResult,
  TmdbSeason,
  TmdbTvShow,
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

export const movieSchema = z
  .object({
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
  })
  .transform((raw): TmdbMovie => ({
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
  }));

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

/** Staffel-Details aus `append_to_response=season/N`. */
export const seasonDetailsSchema = z
  .object({
    id,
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
