import { type PrismaClient, TitleType, WatchStatus } from "@myseries/db";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";
import { isoWeekLabel, isoWeekStart } from "../users/stats.service.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** Höchstzahl der Serien in `topSeries`. */
export const RECAP_TOP_SERIES = 3;
/** Wie weit die Serie («Streak») höchstens zurückgerechnet wird. */
export const RECAP_STREAK_MAX_DAYS = 366;

export interface RecapTitle {
  id: PublicTitleId;
  name: string;
  posterPath: string | null;
}

export interface RecapTotals {
  episodes: number;
  movies: number;
  /** Geschätzte Sehzeit in Minuten (Episoden- bzw. Filmlaufzeit, fehlende zählen 0). */
  minutes: number;
}

export interface RecapDay {
  /** `YYYY-MM-DD` (UTC). */
  date: string;
  episodes: number;
  movies: number;
}

export interface WeeklyRecap extends RecapTotals {
  /** ISO-Woche, z. B. `2026-W50`. */
  week: string;
  /** Montag der Woche (UTC), `YYYY-MM-DD`. */
  weekStart: string;
  /** Vorherige und nächste Woche (`null`, wenn die nächste in der Zukunft liegt). */
  previousWeek: string;
  nextWeek: string | null;
  isCurrentWeek: boolean;
  /** Vorwoche zum Vergleich. */
  previous: RecapTotals;
  /** Montag bis Sonntag. */
  days: RecapDay[];
  /** Serien mit den meisten gesehenen Episoden der Woche. */
  topSeries: (RecapTitle & { episodes: number })[];
  /** In dieser Woche als «Gesehen» markierte Filme. */
  moviesWatched: RecapTitle[];
  /** In dieser Woche als «Gesehen» markierte Serien. */
  finishedSeries: RecapTitle[];
  /** Aktuelle Serie aktiver Tage bis heute (oder gestern), unabhängig von der gewählten Woche. */
  streakDays: number;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Montag (UTC) zu einer ISO-Woche wie `2026-W50`; `null` bei ungültiger Angabe. */
export function parseIsoWeek(label: string): Date | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(label);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (week < 1 || week > 53) {
    return null;
  }
  // Der 4. Januar liegt immer in Woche 1.
  const start = new Date(
    isoWeekStart(new Date(Date.UTC(year, 0, 4))).getTime() + (week - 1) * WEEK_MS,
  );
  return isoWeekLabel(start) === label ? start : null;
}

interface MovieRow {
  watchedAt: Date | null;
  title: {
    id: string;
    tmdbId: number;
    name: string;
    posterPath: string | null;
    runtime: number | null;
  };
}

/** Pro Titel nur der früheste Zeitpunkt (ein Film kann in mehreren Listen stehen). */
function firstPerTitle(rows: MovieRow[]): MovieRow[] {
  const byTitle = new Map<string, MovieRow>();
  for (const row of rows) {
    const existing = byTitle.get(row.title.id);
    if (!existing || (row.watchedAt && existing.watchedAt && row.watchedAt < existing.watchedAt)) {
      byTitle.set(row.title.id, row);
    }
  }
  return [...byTitle.values()];
}

/**
 * Wochenrückblick eines Users für die ISO-Woche ab `weekStart` (Montag, UTC): gesehene Episoden
 * (EpisodeProgress) und als «Gesehen» markierte Filme (WatchlistItem.watchedAt), je Tag, mit
 * Vergleich zur Vorwoche, den meistgeschauten Serien und der aktuellen Serie aktiver Tage.
 */
export async function getWeeklyRecap(
  prisma: PrismaClient,
  userId: string,
  weekStart: Date,
  now: Date = new Date(),
): Promise<WeeklyRecap> {
  const start = weekStart;
  const end = new Date(start.getTime() + WEEK_MS);
  const previousStart = new Date(start.getTime() - WEEK_MS);
  const currentWeekStart = isoWeekStart(now);
  const streakFrom = new Date(isoWeekStart(now).getTime() - RECAP_STREAK_MAX_DAYS * DAY_MS);

  const [progress, items, activeDays] = await Promise.all([
    prisma.episodeProgress.findMany({
      where: { userId, watchedAt: { gte: previousStart, lt: end } },
      select: {
        watchedAt: true,
        episode: {
          select: {
            runtime: true,
            season: {
              select: {
                title: { select: { id: true, tmdbId: true, name: true, posterPath: true } },
              },
            },
          },
        },
      },
    }),
    prisma.watchlistItem.findMany({
      where: {
        watchlist: { userId },
        status: WatchStatus.WATCHED,
        watchedAt: { gte: previousStart, lt: end },
      },
      select: {
        watchedAt: true,
        title: {
          select: {
            id: true,
            tmdbId: true,
            type: true,
            name: true,
            posterPath: true,
            runtime: true,
          },
        },
      },
    }),
    prisma.$queryRaw<{ day: Date }[]>`
      SELECT DISTINCT date_trunc('day', "watchedAt") AS day FROM "EpisodeProgress"
      WHERE "userId" = ${userId} AND "watchedAt" >= ${streakFrom}
      UNION
      SELECT DISTINCT date_trunc('day', wi."watchedAt") AS day FROM "WatchlistItem" wi
      JOIN "Watchlist" w ON w."id" = wi."watchlistId"
      WHERE w."userId" = ${userId} AND wi."watchedAt" >= ${streakFrom}`,
  ]);

  const inWeek = (date: Date) => date >= start && date < end;
  const inPrevious = (date: Date) => date >= previousStart && date < start;

  const days: RecapDay[] = Array.from({ length: 7 }, (_, index) => ({
    date: isoDate(new Date(start.getTime() + index * DAY_MS)),
    episodes: 0,
    movies: 0,
  }));
  const dayIndex = (date: Date) => Math.floor((date.getTime() - start.getTime()) / DAY_MS);

  const totals: RecapTotals = { episodes: 0, movies: 0, minutes: 0 };
  const previous: RecapTotals = { episodes: 0, movies: 0, minutes: 0 };
  const series = new Map<string, RecapTitle & { episodes: number; last: number }>();

  for (const row of progress) {
    const runtime = row.episode.runtime ?? 0;
    if (inPrevious(row.watchedAt)) {
      previous.episodes += 1;
      previous.minutes += runtime;
      continue;
    }
    totals.episodes += 1;
    totals.minutes += runtime;
    days[dayIndex(row.watchedAt)]!.episodes += 1;
    const title = row.episode.season.title;
    const entry = series.get(title.id) ?? {
      id: formatTitleId("tv", title.tmdbId),
      name: title.name,
      posterPath: title.posterPath,
      episodes: 0,
      last: 0,
    };
    entry.episodes += 1;
    entry.last = Math.max(entry.last, row.watchedAt.getTime());
    series.set(title.id, entry);
  }

  const movies = firstPerTitle(items.filter((row) => row.title.type === TitleType.MOVIE));
  const moviesWatched: RecapTitle[] = [];
  for (const row of movies) {
    if (!row.watchedAt) {
      continue;
    }
    const runtime = row.title.runtime ?? 0;
    if (inPrevious(row.watchedAt)) {
      previous.movies += 1;
      previous.minutes += runtime;
    } else if (inWeek(row.watchedAt)) {
      totals.movies += 1;
      totals.minutes += runtime;
      days[dayIndex(row.watchedAt)]!.movies += 1;
      moviesWatched.push({
        id: formatTitleId("movie", row.title.tmdbId),
        name: row.title.name,
        posterPath: row.title.posterPath,
      });
    }
  }

  const finishedSeries = firstPerTitle(items.filter((row) => row.title.type === TitleType.TV))
    .filter((row) => row.watchedAt && inWeek(row.watchedAt))
    .map((row) => ({
      id: formatTitleId("tv", row.title.tmdbId),
      name: row.title.name,
      posterPath: row.title.posterPath,
    }));

  const topSeries = [...series.values()]
    .sort((a, b) => b.episodes - a.episodes || b.last - a.last)
    .slice(0, RECAP_TOP_SERIES)
    .map(({ last: _last, ...entry }) => entry);

  return {
    week: isoWeekLabel(start),
    weekStart: isoDate(start),
    previousWeek: isoWeekLabel(previousStart),
    nextWeek: end.getTime() <= currentWeekStart.getTime() ? isoWeekLabel(end) : null,
    isCurrentWeek: start.getTime() === currentWeekStart.getTime(),
    ...totals,
    previous,
    days,
    topSeries,
    moviesWatched,
    finishedSeries,
    streakDays: streakLength(
      activeDays.map((row) => isoDate(row.day)),
      now,
    ),
  };
}

/**
 * Anzahl aufeinanderfolgender aktiver Tage bis heute. Ist heute noch nichts passiert, zählt die
 * Serie ab gestern (sie ist erst gerissen, wenn auch gestern nichts war).
 */
export function streakLength(activeDays: string[], now: Date): number {
  const active = new Set(activeDays);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  let cursor = active.has(isoDate(new Date(today))) ? today : today - DAY_MS;
  let count = 0;
  while (active.has(isoDate(new Date(cursor))) && count <= RECAP_STREAK_MAX_DAYS) {
    count += 1;
    cursor -= DAY_MS;
  }
  return count;
}
