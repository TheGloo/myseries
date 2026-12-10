import { type PrismaClient, TitleType } from "@myseries/db";
import { DEFAULT_ALERTS_TIMEZONE, localDateKey, utcDateKey, utcMidnight } from "../alerts/dates.js";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";

/** Zeitraum ab heute in Tagen (heute eingeschlossen). */
export const UPCOMING_DAYS = 365;
/** Höchstzahl der Einträge. */
export const UPCOMING_LIMIT = 150;

/**
 * Art eines Termins: Episoden einer Staffel am selben Tag (`episodes`), Kinostart (`theatrical`),
 * digitaler Termin (`digital`) oder, bei Filmen ohne Kinostart, das allgemeine
 * Erscheinungsdatum (`release`).
 */
export type UpcomingKind = "episodes" | "theatrical" | "digital" | "release";

export interface UpcomingEntry {
  /** Kalenderdatum YYYY-MM-DD (Termine sind als UTC-Mitternacht gespeichert). */
  date: string;
  kind: UpcomingKind;
  title: {
    id: PublicTitleId;
    type: "movie" | "tv";
    name: string;
    posterPath: string | null;
  };
  /** Nur bei `episodes`. */
  seasonNumber: number | null;
  /** Nur bei `episodes`: alle Episoden der Staffel an diesem Tag, aufsteigend. */
  episodes: { episodeNumber: number; name: string }[];
}

export interface UpcomingResult {
  /** Heute (YYYY-MM-DD, Zeitzone Europe/Zurich wie bei den Erinnerungen). */
  from: string;
  /** Letzter berücksichtigter Tag. */
  until: string;
  entries: UpcomingEntry[];
}

const KIND_ORDER: Record<UpcomingKind, number> = {
  theatrical: 0,
  release: 1,
  digital: 2,
  episodes: 3,
};

/**
 * «Demnächst»: künftige Termine aller Titel in den Watchlists des Users, von heute bis
 * `UPCOMING_DAYS - 1` Tage danach, nach Datum sortiert.
 *
 * - Serien: ausgestrahlte Episoden ab heute (ohne Specials). Episoden derselben Staffel am selben
 *   Tag (z. B. ganze Staffel auf einmal) bilden einen Eintrag.
 * - Filme: Kinostart und digitaler Termin; fehlt der Kinostart, zählt das allgemeine
 *   Erscheinungsdatum.
 * - Der Status in der Watchlist spielt keine Rolle: Auch bei «Gesehen» interessiert eine neue
 *   Staffel. Ein Titel in mehreren Listen zählt einmal.
 *
 * Höchstens `UPCOMING_LIMIT` Einträge (die frühesten).
 */
export async function getUpcoming(
  prisma: PrismaClient,
  userId: string,
  now: Date = new Date(),
): Promise<UpcomingResult> {
  const from = localDateKey(now, DEFAULT_ALERTS_TIMEZONE);
  const range = { gte: utcMidnight(from), lt: utcMidnight(from, UPCOMING_DAYS) };
  const until = utcDateKey(utcMidnight(from, UPCOMING_DAYS - 1));

  const inWatchlist = { watchlistItems: { some: { watchlist: { userId } } } };
  const [episodes, movies] = await Promise.all([
    prisma.episode.findMany({
      where: {
        airDate: range,
        season: { seasonNumber: { gt: 0 }, title: { type: TitleType.TV, ...inWatchlist } },
      },
      select: {
        episodeNumber: true,
        name: true,
        airDate: true,
        season: {
          select: {
            seasonNumber: true,
            title: { select: { id: true, tmdbId: true, name: true, posterPath: true } },
          },
        },
      },
      orderBy: [{ airDate: "asc" }, { episodeNumber: "asc" }],
    }),
    prisma.title.findMany({
      where: {
        type: TitleType.MOVIE,
        ...inWatchlist,
        OR: [
          { theatricalReleaseDate: range },
          { digitalReleaseDate: range },
          { theatricalReleaseDate: null, releaseDate: range },
        ],
      },
      select: {
        tmdbId: true,
        name: true,
        posterPath: true,
        releaseDate: true,
        theatricalReleaseDate: true,
        digitalReleaseDate: true,
      },
    }),
  ]);

  const entries: UpcomingEntry[] = [];
  const episodeGroups = new Map<string, UpcomingEntry>();
  for (const episode of episodes) {
    if (!episode.airDate) {
      continue;
    }
    const { title, seasonNumber } = episode.season;
    const date = utcDateKey(episode.airDate);
    const key = `${title.id}:${seasonNumber}:${date}`;
    let entry = episodeGroups.get(key);
    if (!entry) {
      entry = {
        date,
        kind: "episodes",
        title: {
          id: formatTitleId("tv", title.tmdbId),
          type: "tv",
          name: title.name,
          posterPath: title.posterPath,
        },
        seasonNumber,
        episodes: [],
      };
      episodeGroups.set(key, entry);
      entries.push(entry);
    }
    entry.episodes.push({ episodeNumber: episode.episodeNumber, name: episode.name });
  }

  const inRange = (value: Date | null): value is Date =>
    value !== null && value >= range.gte && value < range.lt;
  for (const movie of movies) {
    const title = {
      id: formatTitleId("movie", movie.tmdbId),
      type: "movie" as const,
      name: movie.name,
      posterPath: movie.posterPath,
    };
    const dates: [UpcomingKind, Date | null][] = [
      ["theatrical", movie.theatricalReleaseDate],
      ["release", movie.theatricalReleaseDate === null ? movie.releaseDate : null],
      ["digital", movie.digitalReleaseDate],
    ];
    for (const [kind, value] of dates) {
      if (inRange(value)) {
        entries.push({
          date: utcDateKey(value),
          kind,
          title,
          seasonNumber: null,
          episodes: [],
        });
      }
    }
  }

  entries.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.title.name.localeCompare(b.title.name, "de") ||
      (a.seasonNumber ?? 0) - (b.seasonNumber ?? 0),
  );
  for (const entry of entries) {
    entry.episodes.sort((a, b) => a.episodeNumber - b.episodeNumber);
  }
  return { from, until, entries: entries.slice(0, UPCOMING_LIMIT) };
}
