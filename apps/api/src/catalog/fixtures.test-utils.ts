import { vi } from "vitest";
import type { TmdbClient, TmdbEpisode, TmdbMovie, TmdbSeason, TmdbTvShow } from "../tmdb/index.js";

/** TmdbClient-Mock: Standardmässig schlägt jeder Aufruf fehl, Tests setzen die Antworten. */
export function createTmdbMock() {
  return {
    searchMulti: vi.fn<TmdbClient["searchMulti"]>(() => Promise.reject(new Error("nicht gemockt"))),
    getMovie: vi.fn<TmdbClient["getMovie"]>(() => Promise.reject(new Error("nicht gemockt"))),
    getTv: vi.fn<TmdbClient["getTv"]>(() => Promise.reject(new Error("nicht gemockt"))),
  } satisfies TmdbClient;
}

export function movie(id: number, overrides: Partial<TmdbMovie> = {}): TmdbMovie {
  return {
    id,
    title: "Matrix",
    originalTitle: "The Matrix",
    overview: "Neo erwacht.",
    posterPath: "/matrix.jpg",
    backdropPath: "/matrix-bg.jpg",
    releaseDate: "1999-03-30",
    runtime: 136,
    status: "Released",
    imdbId: "tt0133093",
    genres: [
      { id: 28, name: "Action" },
      { id: 878, name: "Science Fiction" },
    ],
    ...overrides,
  };
}

export function episode(seasonNumber: number, episodeNumber: number): TmdbEpisode {
  return {
    id: seasonNumber * 1000 + episodeNumber,
    seasonNumber,
    episodeNumber,
    name: `S${seasonNumber}E${episodeNumber}`,
    overview: null,
    airDate: `2011-04-${String(10 + episodeNumber).padStart(2, "0")}`,
    runtime: 55,
    stillPath: null,
  };
}

export function season(seasonNumber: number, episodeNumbers: number[]): TmdbSeason {
  return {
    id: seasonNumber,
    seasonNumber,
    name: `Staffel ${seasonNumber}`,
    overview: null,
    airDate: "2011-04-17",
    posterPath: null,
    episodeCount: episodeNumbers.length,
    episodes: episodeNumbers.map((n) => episode(seasonNumber, n)),
  };
}

export function tvShow(id: number, seasons: TmdbSeason[], overrides: Partial<TmdbTvShow> = {}) {
  const show: TmdbTvShow = {
    id,
    name: "Game of Thrones",
    originalName: "Game of Thrones",
    overview: "Winter naht.",
    posterPath: "/got.jpg",
    backdropPath: null,
    firstAirDate: "2011-04-17",
    lastAirDate: "2019-05-19",
    status: "Ended",
    inProduction: false,
    numberOfSeasons: seasons.length,
    numberOfEpisodes: seasons.reduce((sum, s) => sum + s.episodes.length, 0),
    genres: [{ id: 18, name: "Drama" }],
    nextEpisodeToAir: null,
    seasons,
    ...overrides,
  };
  return show;
}
