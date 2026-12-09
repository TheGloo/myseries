/**
 * DTOs des TMDB-Clients. Felder sind camelCase; leere Strings von TMDB
 * (z. B. fehlendes Datum) werden zu `null`. Datumsangaben im Format YYYY-MM-DD.
 */

export type TmdbMediaType = "movie" | "tv";

export interface TmdbGenre {
  id: number;
  name: string;
}

export interface TmdbSearchMovieResult {
  mediaType: "movie";
  id: number;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: string | null;
  popularity: number | null;
  voteAverage: number | null;
}

export interface TmdbSearchTvResult {
  mediaType: "tv";
  id: number;
  name: string;
  originalName: string | null;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  firstAirDate: string | null;
  popularity: number | null;
  voteAverage: number | null;
}

export type TmdbSearchResult = TmdbSearchMovieResult | TmdbSearchTvResult;

export interface TmdbSearchPage {
  page: number;
  /** Gesamtzahlen laut TMDB, inklusive herausgefilterter Personen-Treffer. */
  totalPages: number;
  totalResults: number;
  /** Nur Filme und Serien; Personen werden herausgefiltert. */
  results: TmdbSearchResult[];
}

export interface TmdbMovie {
  id: number;
  title: string;
  originalTitle: string | null;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: string | null;
  runtime: number | null;
  status: string | null;
  imdbId: string | null;
  genres: TmdbGenre[];
}

export interface TmdbEpisode {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  name: string | null;
  overview: string | null;
  airDate: string | null;
  runtime: number | null;
  stillPath: string | null;
}

export interface TmdbSeason {
  id: number;
  seasonNumber: number;
  name: string | null;
  overview: string | null;
  airDate: string | null;
  posterPath: string | null;
  episodeCount: number;
  episodes: TmdbEpisode[];
}

export interface TmdbTvShow {
  id: number;
  name: string;
  originalName: string | null;
  overview: string | null;
  posterPath: string | null;
  backdropPath: string | null;
  firstAirDate: string | null;
  lastAirDate: string | null;
  status: string | null;
  inProduction: boolean;
  numberOfSeasons: number;
  numberOfEpisodes: number;
  genres: TmdbGenre[];
  nextEpisodeToAir: TmdbEpisode | null;
  /** Alle Staffeln (inkl. Specials = Staffel 0, falls vorhanden) mit Episoden. */
  seasons: TmdbSeason[];
}

/**
 * Schnittstelle für den Zugriff auf TMDB. Andere Module hängen nur von diesem
 * Interface ab, damit in Tests ein Mock injiziert werden kann.
 */
export interface TmdbClient {
  /** Sucht Filme und Serien (Personen werden herausgefiltert). `page` beginnt bei 1. */
  searchMulti(query: string, page?: number): Promise<TmdbSearchPage>;
  getMovie(id: number): Promise<TmdbMovie>;
  /** Lädt eine Serie inklusive aller Staffeln und Episoden. */
  getTv(id: number): Promise<TmdbTvShow>;
}
