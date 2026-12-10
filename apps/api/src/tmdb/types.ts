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

/** Anbieter (Streamingdienst, Shop) aus den Watch-Providern, z. B. Netflix. */
export interface TmdbWatchProvider {
  id: number;
  name: string;
  logoPath: string | null;
}

/** Angebote eines Titels in einer Region, je Art nach Priorität von TMDB sortiert. */
export interface TmdbWatchProviders {
  region: string;
  /** Übersichtsseite bei TMDB (verlinkt weiter zu den Anbietern); `null` ohne Angebote. */
  link: string | null;
  /** Im Abo enthalten. */
  flatrate: TmdbWatchProvider[];
  /** Kostenlos. */
  free: TmdbWatchProvider[];
  /** Kostenlos mit Werbung. */
  ads: TmdbWatchProvider[];
  rent: TmdbWatchProvider[];
  buy: TmdbWatchProvider[];
}

/** Zeitraum für {@link TmdbClient.getTrending}. */
export type TmdbTrendingWindow = "day" | "week";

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
  /**
   * Kinostart aus `release_dates` (Typ 3, sonst Typ 2) in der konfigurierten
   * Region, sonst in der ersten Fallback-Region (DE, US) mit Eintrag.
   */
  theatricalReleaseDate: string | null;
  /** Digitale Veröffentlichung aus `release_dates` (Typ 4), gleiche Regionslogik. */
  digitalReleaseDate: string | null;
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
  /**
   * TMDB-ID der Staffel. `null`, wenn TMDB sie in den Staffeldetails nicht als
   * Zahl liefert (wird nicht gespeichert, nur informativ).
   */
  id: number | null;
  seasonNumber: number;
  name: string | null;
  overview: string | null;
  airDate: string | null;
  posterPath: string | null;
  episodeCount: number;
  episodes: TmdbEpisode[];
  /**
   * `true`, wenn die Staffeldetails (Episoden) geladen wurden. Bei `false`
   * ist `episodes` leer und darf nicht als "keine Episoden" gelesen werden.
   */
  episodesLoaded: boolean;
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

export interface TmdbGetTvOptions {
  /**
   * Bereits bekannte Staffeln (Staffelnummer -> Episodenzahl). Ohne Angabe
   * werden die Details aller Staffeln geladen. Mit Angabe nur für neue
   * Staffeln, Staffeln mit geänderter Episodenzahl sowie die letzte und die
   * laufende Staffel (nächste Episode); übrige Staffeln haben
   * `episodesLoaded: false`.
   */
  knownSeasons?: ReadonlyMap<number, number>;
}

/**
 * Schnittstelle für den Zugriff auf TMDB. Andere Module hängen nur von diesem
 * Interface ab, damit in Tests ein Mock injiziert werden kann.
 */
export interface TmdbClient {
  /** Sucht Filme und Serien (Personen werden herausgefiltert). `page` beginnt bei 1. */
  searchMulti(query: string, page?: number): Promise<TmdbSearchPage>;
  /**
   * Angesagte Filme und Serien des Tages bzw. der Woche (erste Seite, Personen werden
   * herausgefiltert), in der Reihenfolge von TMDB.
   */
  getTrending(window?: TmdbTrendingWindow): Promise<TmdbSearchResult[]>;
  /**
   * Streaming-, Leih- und Kaufangebote (Daten von JustWatch) in der konfigurierten Region. Leere
   * Listen, wenn TMDB für die Region nichts kennt.
   */
  getWatchProviders(type: TmdbMediaType, id: number): Promise<TmdbWatchProviders>;
  /** Lädt einen Film inklusive Kinostart und digitalem Termin (`release_dates`). */
  getMovie(id: number): Promise<TmdbMovie>;
  /** Lädt eine Serie inklusive Staffeln und Episoden (siehe {@link TmdbGetTvOptions}). */
  getTv(id: number, options?: TmdbGetTvOptions): Promise<TmdbTvShow>;
}
