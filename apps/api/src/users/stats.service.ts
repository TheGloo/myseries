import { Prisma, type PrismaClient } from "@myseries/db";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";

/** Anzahl ISO-Wochen (UTC) in `activity`, inkl. der laufenden Woche. */
export const ACTIVITY_WEEKS = 12;
/** Höchstzahl Genres in `topGenres`. */
export const TOP_GENRES_LIMIT = 5;
/** Höchstzahl Serien in `currentlyWatching`. */
export const CURRENTLY_WATCHING_LIMIT = 10;

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

export interface GenreCount {
  genre: string;
  count: number;
}

export interface ActivityWeek {
  /** ISO-Woche, z. B. `2026-W50`. */
  week: string;
  /** Montag der Woche (UTC), `YYYY-MM-DD`. */
  weekStart: string;
  episodes: number;
  movies: number;
}

export interface CurrentlyWatching {
  titleId: PublicTitleId;
  name: string;
  posterPath: string | null;
  watchedEpisodes: number;
  totalEpisodes: number;
  lastWatchedAt: string | null;
}

export interface UserStats {
  moviesWatched: number;
  seriesWatched: number;
  seriesStarted: number;
  episodesWatched: number;
  watchTimeHours: number;
  watchTimeIncomplete: boolean;
  topGenres: GenreCount[];
  activity: ActivityWeek[];
  currentlyWatching: CurrentlyWatching[];
}

/** Montag 00:00 UTC der ISO-Woche, in der `date` liegt. */
export function isoWeekStart(date: Date): Date {
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const weekday = (new Date(midnight).getUTCDay() + 6) % 7; // Montag = 0
  return new Date(midnight - weekday * DAY_MS);
}

/** ISO-Wochenbezeichnung (`YYYY-Www`) zum Montag `weekStart`. */
export function isoWeekLabel(weekStart: Date): string {
  const thursday = new Date(weekStart.getTime() + 3 * DAY_MS);
  const year = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / WEEK_MS) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Zeitpunkt als Literal für `timestamp` (ohne Zeitzone; Prisma speichert UTC). */
function timestampParam(date: Date): string {
  return date.toISOString().replace("Z", "");
}

/**
 * Gemeinsame CTEs aller Stats-Abfragen:
 * - `user_titles`: jeder Titel des Users genau einmal (über alle Listen), mit `watched`/`watching`
 *   und dem frühesten `watchedAt` der WATCHED-Einträge.
 * - `progress`: gesehene Episoden mit Staffelnummer und Laufzeit (Episode → Titel, 0 gilt als
 *   fehlend).
 * - `stats_titles`: gezählte Titel (gesehene Filme und begonnene Serien) für die Genres.
 */
function baseCtes(userId: string): Prisma.Sql {
  return Prisma.sql`
    user_titles AS (
      SELECT wi."titleId",
             t."type",
             bool_or(wi."status" = 'WATCHED') AS watched,
             bool_or(wi."status" = 'WATCHING') AS watching,
             MIN(wi."watchedAt") FILTER (WHERE wi."status" = 'WATCHED') AS "watchedAt",
             NULLIF(t."runtime", 0) AS runtime
      FROM "WatchlistItem" wi
      JOIN "Watchlist" w ON w."id" = wi."watchlistId"
      JOIN "Title" t ON t."id" = wi."titleId"
      WHERE w."userId" = ${userId}
      GROUP BY wi."titleId", t."type", t."runtime"
    ),
    progress AS (
      SELECT s."titleId",
             s."seasonNumber",
             ep."watchedAt",
             COALESCE(NULLIF(e."runtime", 0), NULLIF(t."runtime", 0)) AS runtime
      FROM "EpisodeProgress" ep
      JOIN "Episode" e ON e."id" = ep."episodeId"
      JOIN "Season" s ON s."id" = e."seasonId"
      JOIN "Title" t ON t."id" = s."titleId"
      WHERE ep."userId" = ${userId}
    ),
    watched_movies AS (
      SELECT "titleId", "watchedAt", runtime
      FROM user_titles
      WHERE "type" = 'MOVIE' AND watched
    ),
    stats_titles AS (
      SELECT "titleId" FROM watched_movies
      UNION
      SELECT "titleId" FROM user_titles WHERE "type" = 'TV' AND (watched OR watching)
      UNION
      SELECT "titleId" FROM progress
    )`;
}

interface SummaryRow {
  moviesWatched: number;
  seriesWatched: number;
  seriesStarted: number;
  episodesWatched: number;
  watchTimeMinutes: number;
  watchTimeIncomplete: boolean;
}

interface ActivityRow {
  weekStart: string;
  episodes: number;
  movies: number;
}

interface CurrentlyWatchingRow {
  tmdbId: number;
  name: string;
  posterPath: string | null;
  watchedEpisodes: number;
  totalEpisodes: number;
  lastWatchedAt: Date | null;
}

/**
 * Statistiken zum Sehverhalten eines Users, vollständig in der DB aggregiert (feste Anzahl
 * Abfragen, unabhängig von der Anzahl Titel). Jeder Titel zählt pro User nur einmal, auch wenn er
 * in mehreren Listen steht.
 *
 * - `moviesWatched`/`seriesWatched`: Filme bzw. Serien mit Status WATCHED in mindestens einer Liste.
 * - `seriesStarted`: Serien mit WATCHING/WATCHED oder mindestens einer gesehenen Episode.
 * - `episodesWatched`: gesehene Episoden (EpisodeProgress).
 * - `watchTimeHours`: Laufzeit gesehener Episoden (Episode.runtime → Title.runtime → 0) plus
 *   gesehener Filme (Title.runtime → 0), in Stunden mit einer Nachkommastelle;
 *   `watchTimeIncomplete`, wenn dabei eine Laufzeit fehlte.
 * - `topGenres`: höchstens 5 Genres der gesehenen Filme und begonnenen Serien, nach Anzahl Titel
 *   absteigend, bei Gleichstand alphabetisch.
 * - `activity`: die letzten 12 ISO-Wochen (UTC, inkl. laufender Woche, älteste zuerst, lückenlos)
 *   mit gesehenen Episoden und Filmen (Film: frühestes `watchedAt`).
 * - `currentlyWatching`: höchstens 10 Serien im Status WATCHING, zuletzt gesehene zuerst.
 *   `watchedEpisodes`/`totalEpisodes` zählen nur reguläre Episoden, ohne Specials (Staffel 0);
 *   `lastWatchedAt` berücksichtigt auch gesehene Specials.
 */
export async function computeUserStats(
  prisma: PrismaClient,
  userId: string,
  now: Date = new Date(),
): Promise<UserStats> {
  const currentWeek = isoWeekStart(now);
  const rangeStart = new Date(currentWeek.getTime() - (ACTIVITY_WEEKS - 1) * WEEK_MS);
  const rangeEnd = new Date(currentWeek.getTime() + WEEK_MS);
  const ctes = baseCtes(userId);

  const [summaryRows, genreRows, activityRows, watchingRows] = await Promise.all([
    prisma.$queryRaw<SummaryRow[]>`
      WITH ${ctes}
      SELECT
        (SELECT COUNT(*) FROM watched_movies)::int AS "moviesWatched",
        (SELECT COUNT(*) FROM user_titles WHERE "type" = 'TV' AND watched)::int AS "seriesWatched",
        (SELECT COUNT(*) FROM stats_titles st JOIN "Title" t ON t."id" = st."titleId"
          WHERE t."type" = 'TV')::int AS "seriesStarted",
        (SELECT COUNT(*) FROM progress)::int AS "episodesWatched",
        ((SELECT COALESCE(SUM(runtime), 0) FROM progress)
          + (SELECT COALESCE(SUM(runtime), 0) FROM watched_movies))::int AS "watchTimeMinutes",
        (EXISTS (SELECT 1 FROM progress WHERE runtime IS NULL)
          OR EXISTS (SELECT 1 FROM watched_movies WHERE runtime IS NULL)) AS "watchTimeIncomplete"`,
    prisma.$queryRaw<GenreCount[]>`
      WITH ${ctes}
      SELECT g.genre AS genre, COUNT(DISTINCT t."id")::int AS count
      FROM stats_titles st
      JOIN "Title" t ON t."id" = st."titleId"
      CROSS JOIN LATERAL unnest(t."genres") AS g(genre)
      GROUP BY g.genre
      ORDER BY 2 DESC, 1 ASC
      LIMIT ${TOP_GENRES_LIMIT}::int`,
    prisma.$queryRaw<ActivityRow[]>`
      WITH ${ctes},
      events AS (
        SELECT "watchedAt" AS event_at, 1 AS episodes, 0 AS movies FROM progress
        UNION ALL
        SELECT "watchedAt" AS event_at, 0 AS episodes, 1 AS movies FROM watched_movies
        WHERE "watchedAt" IS NOT NULL
      )
      SELECT to_char(date_trunc('week', event_at), 'YYYY-MM-DD') AS "weekStart",
             SUM(episodes)::int AS episodes,
             SUM(movies)::int AS movies
      FROM events
      WHERE event_at >= ${timestampParam(rangeStart)}::timestamp
        AND event_at < ${timestampParam(rangeEnd)}::timestamp
      GROUP BY 1`,
    prisma.$queryRaw<CurrentlyWatchingRow[]>`
      WITH ${ctes}
      SELECT t."tmdbId",
             t."name",
             t."posterPath",
             COALESCE(pr.n, 0)::int AS "watchedEpisodes",
             COALESCE(tot.n, 0)::int AS "totalEpisodes",
             pr.last_at AS "lastWatchedAt"
      FROM user_titles ut
      JOIN "Title" t ON t."id" = ut."titleId"
      LEFT JOIN (
        SELECT "titleId",
               COUNT(*) FILTER (WHERE "seasonNumber" > 0) AS n,
               MAX("watchedAt") AS last_at
        FROM progress
        GROUP BY "titleId"
      ) pr ON pr."titleId" = t."id"
      LEFT JOIN LATERAL (
        -- Specials (Staffel 0) zählen nicht zur Gesamtzahl der Episoden.
        SELECT COUNT(*) AS n
        FROM "Episode" e
        JOIN "Season" s ON s."id" = e."seasonId"
        WHERE s."titleId" = t."id" AND s."seasonNumber" > 0
      ) tot ON true
      WHERE ut."type" = 'TV' AND ut.watching
      ORDER BY pr.last_at DESC NULLS LAST, t."name" ASC, t."id" ASC
      LIMIT ${CURRENTLY_WATCHING_LIMIT}::int`,
  ]);

  const summary = summaryRows[0];
  const byWeek = new Map(activityRows.map((row) => [row.weekStart, row]));
  const activity: ActivityWeek[] = [];
  for (let i = 0; i < ACTIVITY_WEEKS; i += 1) {
    const start = new Date(rangeStart.getTime() + i * WEEK_MS);
    const row = byWeek.get(isoDate(start));
    activity.push({
      week: isoWeekLabel(start),
      weekStart: isoDate(start),
      episodes: row?.episodes ?? 0,
      movies: row?.movies ?? 0,
    });
  }

  return {
    moviesWatched: summary?.moviesWatched ?? 0,
    seriesWatched: summary?.seriesWatched ?? 0,
    seriesStarted: summary?.seriesStarted ?? 0,
    episodesWatched: summary?.episodesWatched ?? 0,
    watchTimeHours: Math.round((summary?.watchTimeMinutes ?? 0) / 6) / 10,
    watchTimeIncomplete: summary?.watchTimeIncomplete ?? false,
    topGenres: genreRows.map((row) => ({ genre: row.genre, count: row.count })),
    activity,
    currentlyWatching: watchingRows.map((row) => ({
      titleId: formatTitleId("tv", row.tmdbId),
      name: row.name,
      posterPath: row.posterPath,
      watchedEpisodes: row.watchedEpisodes,
      totalEpisodes: row.totalEpisodes,
      lastWatchedAt: row.lastWatchedAt ? row.lastWatchedAt.toISOString() : null,
    })),
  };
}
