import type { ContentEventType, ReleaseKind } from "@myseries/db";

/**
 * Erkennung von Content-Änderungen als reine Funktion: alter Stand (aus der DB)
 * und neuer Stand (von TMDB) rein, erkannte Ereignisse raus. Keine I/O, damit
 * die Regeln isoliert testbar sind.
 *
 * Regeln:
 * - Ohne alten Stand (Erstanlage) entstehen keine Events (Baseline).
 * - Filme: Kinostart und digitaler Termin. Erstmals bekannt -> RELEASE_DATE,
 *   geändert -> DATE_CHANGED mit previousDate. Entfallene Termine erzeugen nichts.
 * - Serien: neue Staffel -> NEW_SEASON (ohne zusätzliche NEW_EPISODE für deren
 *   Episoden); neue Episode in bekannter Staffel -> NEW_EPISODE; Termine von
 *   Staffeln und Episoden wie bei Filmen (RELEASE_DATE / DATE_CHANGED).
 * - Specials (Staffel 0) werden ignoriert.
 * - Staffeln, deren Episoden beim Sync nicht geladen wurden
 *   (`episodesLoaded: false`), werden nur auf Staffelebene verglichen.
 *
 * Der `dedupeKey` ist fachlich eindeutig pro Titel; ein wiederholter Sync mit
 * demselben Stand oder dieselbe Änderung aus zwei parallelen Syncs ergibt
 * denselben Schlüssel und wird über @@unique([titleId, dedupeKey]) verworfen.
 */

export interface TrackedEpisode {
  episodeNumber: number;
  airDate: Date | null;
}

export interface TrackedSeason {
  seasonNumber: number;
  airDate: Date | null;
  /** Standard `true`; bei `false` werden die Episoden nicht verglichen. */
  episodesLoaded?: boolean;
  episodes: TrackedEpisode[];
}

export interface TrackedMovieState {
  type: "movie";
  theatricalReleaseDate: Date | null;
  digitalReleaseDate: Date | null;
}

export interface TrackedTvState {
  type: "tv";
  seasons: TrackedSeason[];
}

export type TrackedState = TrackedMovieState | TrackedTvState;

export interface DetectedEvent {
  type: ContentEventType;
  releaseKind: ReleaseKind | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  eventDate: Date | null;
  previousDate: Date | null;
  dedupeKey: string;
}

/** Specials (Staffel 0) lösen keine Events aus. */
const SPECIALS_SEASON = 0;

export function detectContentEvents(
  previous: TrackedState | null,
  next: TrackedState,
): DetectedEvent[] {
  if (!previous || previous.type !== next.type) {
    return [];
  }
  if (previous.type === "movie" && next.type === "movie") {
    return [
      ...detectDateChange(
        "THEATRICAL",
        "movie:theatrical",
        previous.theatricalReleaseDate,
        next.theatricalReleaseDate,
        null,
        null,
      ),
      ...detectDateChange(
        "DIGITAL",
        "movie:digital",
        previous.digitalReleaseDate,
        next.digitalReleaseDate,
        null,
        null,
      ),
    ];
  }
  if (previous.type === "tv" && next.type === "tv") {
    return detectTv(previous, next);
  }
  return [];
}

function detectTv(previous: TrackedTvState, next: TrackedTvState): DetectedEvent[] {
  const events: DetectedEvent[] = [];
  const oldSeasons = new Map(previous.seasons.map((s) => [s.seasonNumber, s]));

  for (const season of sortBy(next.seasons, (s) => s.seasonNumber)) {
    const n = season.seasonNumber;
    if (n === SPECIALS_SEASON) {
      continue;
    }
    const old = oldSeasons.get(n);
    if (!old) {
      events.push({
        type: "NEW_SEASON",
        releaseKind: "SEASON_AIR",
        seasonNumber: n,
        episodeNumber: null,
        eventDate: season.airDate,
        previousDate: null,
        dedupeKey: `season:${n}:new`,
      });
      continue;
    }

    events.push(
      ...detectDateChange("SEASON_AIR", `season:${n}`, old.airDate, season.airDate, n, null),
    );

    if (season.episodesLoaded === false) {
      continue;
    }
    const oldEpisodes = new Map(old.episodes.map((e) => [e.episodeNumber, e]));
    for (const episode of sortBy(season.episodes, (e) => e.episodeNumber)) {
      const e = episode.episodeNumber;
      const oldEpisode = oldEpisodes.get(e);
      if (!oldEpisode) {
        events.push({
          type: "NEW_EPISODE",
          releaseKind: "EPISODE_AIR",
          seasonNumber: n,
          episodeNumber: e,
          eventDate: episode.airDate,
          previousDate: null,
          dedupeKey: `episode:${n}:${e}:new`,
        });
        continue;
      }
      events.push(
        ...detectDateChange(
          "EPISODE_AIR",
          `episode:${n}:${e}`,
          oldEpisode.airDate,
          episode.airDate,
          n,
          e,
        ),
      );
    }
  }
  return events;
}

/** Vergleicht einen Termin: neu bekannt -> RELEASE_DATE, verschoben -> DATE_CHANGED. */
function detectDateChange(
  releaseKind: ReleaseKind,
  keyPrefix: string,
  before: Date | null,
  after: Date | null,
  seasonNumber: number | null,
  episodeNumber: number | null,
): DetectedEvent[] {
  if (!after) {
    return [];
  }
  const afterKey = dayKey(after);
  if (!before) {
    return [
      {
        type: "RELEASE_DATE",
        releaseKind,
        seasonNumber,
        episodeNumber,
        eventDate: after,
        previousDate: null,
        dedupeKey: `${keyPrefix}:release:${afterKey}`,
      },
    ];
  }
  const beforeKey = dayKey(before);
  if (beforeKey === afterKey) {
    return [];
  }
  return [
    {
      type: "DATE_CHANGED",
      releaseKind,
      seasonNumber,
      episodeNumber,
      eventDate: after,
      previousDate: before,
      dedupeKey: `${keyPrefix}:changed:${beforeKey}>${afterKey}`,
    },
  ];
}

/** Termine sind tagesgenau (YYYY-MM-DD, UTC). */
function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function sortBy<T>(items: readonly T[], key: (item: T) => number): T[] {
  return [...items].sort((a, b) => key(a) - key(b));
}
