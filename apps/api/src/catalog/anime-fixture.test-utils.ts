import { seasonDetailsSchema, tvFromRaw, tvSchema } from "../tmdb/schemas.js";
import type { TmdbTvShow } from "../tmdb/index.js";

/**
 * Fixture-Generator für eine grosse Anime-Serie, wie sie TMDB liefert (Rohantwort in
 * snake_case), z. B. One Piece (tv-37854): viele Staffeln plus Staffel 0 (Specials).
 *
 * Eingebaute Eigenheiten:
 * - fehlende Episodennamen (`name: null` bzw. `""`),
 * - leere oder fehlende `air_date` (`""` bzw. `null`) und fehlende Laufzeit,
 * - doppelte Episodennummern innerhalb einer Staffel (je Staffel eine).
 *
 * Die Rohdaten laufen durch dieselben zod-Schemas wie im HttpTmdbClient, damit Tests
 * auch prüfen, dass das Schema an diesen Eigenheiten nicht scheitert.
 */
export interface AnimeSeriesOptions {
  /** Anzahl regulärer Staffeln (ohne Staffel 0). */
  seasons?: number;
  /** Episoden je regulärer Staffel (ohne Duplikat). */
  episodesPerSeason?: number;
  /** Episoden in Staffel 0 (Specials); 0 = keine Staffel 0. */
  specials?: number;
  name?: string;
}

export interface RawAnimeSeries {
  tv: Record<string, unknown>;
  seasons: Record<string, unknown>[];
}

const DAY = 24 * 60 * 60 * 1000;
const FIRST_AIR = Date.UTC(1999, 9, 20);

function isoDate(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

function rawEpisode(seasonNumber: number, episodeNumber: number, index: number, idOffset = 0) {
  return {
    id: 1_000_000 + seasonNumber * 10_000 + episodeNumber + idOffset,
    season_number: seasonNumber,
    episode_number: episodeNumber,
    // Jede 7. Episode ohne Namen, jede 13. mit leerem Namen.
    name: index % 7 === 0 ? null : index % 13 === 0 ? "" : `Folge ${seasonNumber}-${episodeNumber}`,
    overview: index % 5 === 0 ? "" : `Inhalt ${seasonNumber}-${episodeNumber}`,
    // Jede 11. Episode mit leerer, jede 17. ohne air_date.
    air_date:
      index % 11 === 0 ? "" : index % 17 === 0 ? null : isoDate(FIRST_AIR + index * 7 * DAY),
    runtime: index % 9 === 0 ? null : 24,
    still_path: null,
  };
}

/** Rohantwort (TMDB-JSON) für Serie und Staffeldetails. */
export function rawAnimeSeries(tmdbId: number, options: AnimeSeriesOptions = {}): RawAnimeSeries {
  const seasonCount = options.seasons ?? 20;
  const perSeason = options.episodesPerSeason ?? 54;
  const specials = options.specials ?? 30;
  const seasons: Record<string, unknown>[] = [];
  let index = 1;

  if (specials > 0) {
    const episodes = Array.from({ length: specials }, (_, i) => rawEpisode(0, i + 1, index++));
    seasons.push({
      id: tmdbId * 100,
      season_number: 0,
      name: "Specials",
      overview: "",
      air_date: "",
      poster_path: null,
      episodes,
    });
  }
  for (let s = 1; s <= seasonCount; s++) {
    const firstIndex = index;
    const episodes = Array.from({ length: perSeason }, (_, i) => rawEpisode(s, i + 1, index++));
    // Doppelte Episodennummer: TMDB listet dieselbe Nummer zweimal (z. B. Doppelfolge).
    episodes.push(rawEpisode(s, perSeason, index++, 5_000));
    seasons.push({
      id: tmdbId * 100 + s,
      season_number: s,
      name: s % 4 === 0 ? null : `Staffel ${s}`,
      overview: null,
      air_date: isoDate(FIRST_AIR + firstIndex * 7 * DAY),
      poster_path: `/s${s}.jpg`,
      episodes,
    });
  }

  const tv = {
    id: tmdbId,
    name: options.name ?? "One Piece",
    original_name: "ワンピース",
    overview: "Piraten.",
    poster_path: "/op.jpg",
    backdrop_path: null,
    first_air_date: "1999-10-20",
    last_air_date: isoDate(FIRST_AIR + (index - 1) * 7 * DAY),
    status: "Returning Series",
    in_production: true,
    number_of_seasons: seasonCount,
    number_of_episodes: index - 1,
    genres: [{ id: 16, name: "Animation" }],
    next_episode_to_air: null,
    seasons: seasons.map((season) => ({
      id: season.id,
      season_number: season.season_number,
      name: season.name,
      overview: season.overview,
      air_date: season.air_date,
      poster_path: season.poster_path,
      episode_count: (season.episodes as unknown[]).length,
    })),
  };
  return { tv, seasons };
}

/** Parst die Rohantwort mit den zod-Schemas des TMDB-Clients zum DTO. */
export function parseAnimeSeries(raw: RawAnimeSeries): TmdbTvShow {
  return tvFromRaw(
    tvSchema.parse(raw.tv),
    raw.seasons.map((season) => seasonDetailsSchema.parse(season)),
  );
}

/** Generiert und parst eine Anime-Serie (Standard: 20 Staffeln + Specials, ca. 1100 Episoden). */
export function animeSeries(tmdbId: number, options: AnimeSeriesOptions = {}): TmdbTvShow {
  return parseAnimeSeries(rawAnimeSeries(tmdbId, options));
}
