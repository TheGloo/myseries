import { type PrismaClient, TitleType, WatchStatus } from "@myseries/db";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";
import { startOfNextUtcDay } from "./service.js";

/** Höchstzahl der Serien in «Weiterschauen». */
export const UP_NEXT_LIMIT = 20;
/** Höchstzahl der Serien, deren Episoden geladen werden (die zuletzt aktiven zuerst). */
export const UP_NEXT_CANDIDATE_LIMIT = 50;

export interface UpNextEpisode {
  id: string;
  seasonNumber: number;
  episodeNumber: number;
  name: string;
  /** ISO-Datum der Ausstrahlung oder `null`, wenn TMDB keines kennt. */
  airDate: string | null;
  runtime: number | null;
}

export interface UpNextItem {
  title: {
    id: PublicTitleId;
    name: string;
    posterPath: string | null;
    backdropPath: string | null;
  };
  /** Nächste bereits ausgestrahlte, noch nicht gesehene Episode (nach der zuletzt gesehenen). */
  nextEpisode: UpNextEpisode | null;
  /** Nur ohne `nextEpisode`: nächste angekündigte Episode mit bekanntem Termin. */
  upcomingEpisode: UpNextEpisode | null;
  /** Gesehene reguläre Episoden (ohne Specials). */
  watchedCount: number;
  /** Bis heute ausgestrahlte reguläre Episoden (ohne Specials). */
  airedCount: number;
  /** Letzte Aktivität: zuletzt gesehene Episode oder letzte Änderung am Watchlist-Eintrag. */
  lastActivityAt: string;
  /** Vom User als «Schaue ich gerade» gewählte Serie (steht immer zuoberst). */
  isNowWatching: boolean;
}

export interface UpNextOptions {
  /**
   * Nur diese Serie (interne Titel-ID) auswerten, unabhängig von Status und Fortschritt. Ist der
   * User auf dem aktuellen Stand, kommt die Serie trotzdem zurück (ohne nächste Episode).
   */
  titleId?: string;
}

interface Candidate {
  titleId: string;
  title: UpNextItem["title"];
  watching: boolean;
  lastActivity: Date;
}

interface EpisodeRow {
  id: string;
  episodeNumber: number;
  name: string;
  airDate: Date | null;
  runtime: number | null;
  season: { seasonNumber: number; titleId: string };
}

function toEpisode(row: EpisodeRow): UpNextEpisode {
  return {
    id: row.id,
    seasonNumber: row.season.seasonNumber,
    episodeNumber: row.episodeNumber,
    name: row.name,
    airDate: row.airDate ? row.airDate.toISOString() : null,
    runtime: row.runtime,
  };
}

function later(a: Date, b: Date): Date {
  return a.getTime() >= b.getTime() ? a : b;
}

/**
 * «Weiterschauen» des Users: Serien aus den eigenen Watchlists, die er gerade schaut, jeweils mit
 * der nächsten Episode.
 *
 * - Berücksichtigt werden Serien mit einem Eintrag «Läuft» oder mit bereits gesehenen Episoden;
 *   Serien, deren Einträge alle «Gesehen» sind, fallen weg. Steht eine Serie in mehreren Listen,
 *   zählt sie einmal.
 * - Nächste Episode: die erste reguläre Episode (ohne Staffel 0) nach der zuletzt gesehenen (nach
 *   Staffel und Episode), die noch nicht gesehen ist. Lücken davor (übersprungene Episoden) zählen
 *   nicht. Ohne gesehene Episode ist es die erste Episode.
 * - Ist diese Episode bis heute (UTC) ausgestrahlt, steht sie in `nextEpisode`. Sonst ist der User
 *   auf dem aktuellen Stand: Hat sie einen Termin, steht sie in `upcomingEpisode`, ohne Termin
 *   fällt die Serie weg.
 * - Sortierung: zuerst Serien mit `nextEpisode` nach letzter Aktivität (neueste zuerst), danach
 *   solche mit `upcomingEpisode` nach Termin (früheste zuerst). Höchstens `UP_NEXT_LIMIT`.
 *
 * - Die als «Schaue ich gerade» gewählte Serie (`User.nowWatchingTitleId`) steht vor allen anderen
 *   und hat `isNowWatching: true`.
 *
 * Vier Abfragen (Auswahl, Einträge, Fortschritt, Episoden der Kandidaten), unabhängig von der
 * Anzahl Serien.
 */
export async function getUpNext(
  prisma: PrismaClient,
  userId: string,
  now: Date = new Date(),
  options: UpNextOptions = {},
): Promise<UpNextItem[]> {
  const single = options.titleId;
  const [user, items] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { nowWatchingTitleId: true } }),
    prisma.watchlistItem.findMany({
      where: {
        watchlist: { userId },
        title: single ? { id: single, type: TitleType.TV } : { type: TitleType.TV },
      },
      select: {
        status: true,
        updatedAt: true,
        title: {
          select: { id: true, tmdbId: true, name: true, posterPath: true, backdropPath: true },
        },
      },
    }),
  ]);
  const nowWatchingId = user?.nowWatchingTitleId ?? null;
  if (items.length === 0) {
    return [];
  }

  const byTitle = new Map<string, Candidate & { allWatched: boolean }>();
  for (const item of items) {
    const existing = byTitle.get(item.title.id);
    const watched = item.status === WatchStatus.WATCHED;
    const watching = item.status === WatchStatus.WATCHING;
    if (existing) {
      existing.allWatched &&= watched;
      existing.watching ||= watching;
      existing.lastActivity = later(existing.lastActivity, item.updatedAt);
    } else {
      byTitle.set(item.title.id, {
        titleId: item.title.id,
        title: {
          id: formatTitleId("tv", item.title.tmdbId),
          name: item.title.name,
          posterPath: item.title.posterPath,
          backdropPath: item.title.backdropPath,
        },
        watching,
        allWatched: watched,
        lastActivity: item.updatedAt,
      });
    }
  }

  const openTitleIds = [...byTitle.values()]
    .filter((candidate) => single !== undefined || !candidate.allWatched)
    .map((candidate) => candidate.titleId);
  if (openTitleIds.length === 0) {
    return [];
  }

  // Gesehene Episoden der offenen Serien (inkl. Specials für die Aktivität).
  const progress = await prisma.episodeProgress.findMany({
    where: { userId, episode: { season: { titleId: { in: openTitleIds } } } },
    select: {
      episodeId: true,
      watchedAt: true,
      episode: { select: { season: { select: { titleId: true } } } },
    },
  });
  const watchedIds = new Set<string>();
  const hasProgress = new Set<string>();
  for (const row of progress) {
    watchedIds.add(row.episodeId);
    const candidate = byTitle.get(row.episode.season.titleId);
    if (candidate) {
      hasProgress.add(candidate.titleId);
      candidate.lastActivity = later(candidate.lastActivity, row.watchedAt);
    }
  }

  const candidates = [...byTitle.values()]
    .filter((candidate) => single !== undefined || !candidate.allWatched)
    .filter(
      (candidate) =>
        single !== undefined || candidate.watching || hasProgress.has(candidate.titleId),
    )
    // Die gewählte Serie zuerst, damit sie nie dem Kandidatenlimit zum Opfer fällt.
    .sort(
      (a, b) =>
        Number(b.titleId === nowWatchingId) - Number(a.titleId === nowWatchingId) ||
        b.lastActivity.getTime() - a.lastActivity.getTime(),
    )
    .slice(0, UP_NEXT_CANDIDATE_LIMIT);
  if (candidates.length === 0) {
    return [];
  }

  const episodes: EpisodeRow[] = await prisma.episode.findMany({
    where: {
      season: { titleId: { in: candidates.map((c) => c.titleId) }, seasonNumber: { gt: 0 } },
    },
    select: {
      id: true,
      episodeNumber: true,
      name: true,
      airDate: true,
      runtime: true,
      season: { select: { seasonNumber: true, titleId: true } },
    },
    orderBy: [{ season: { seasonNumber: "asc" } }, { episodeNumber: "asc" }],
  });
  const episodesByTitle = new Map<string, EpisodeRow[]>();
  for (const episode of episodes) {
    const list = episodesByTitle.get(episode.season.titleId) ?? [];
    list.push(episode);
    episodesByTitle.set(episode.season.titleId, list);
  }

  const airedBefore = startOfNextUtcDay(now).getTime();
  const isAired = (episode: EpisodeRow) =>
    episode.airDate !== null && episode.airDate.getTime() < airedBefore;

  const result: UpNextItem[] = [];
  for (const candidate of candidates) {
    const list = episodesByTitle.get(candidate.titleId) ?? [];
    let lastWatchedIndex = -1;
    let watchedCount = 0;
    let airedCount = 0;
    list.forEach((episode, index) => {
      if (watchedIds.has(episode.id)) {
        lastWatchedIndex = index;
        watchedCount += 1;
      }
      if (isAired(episode)) {
        airedCount += 1;
      }
    });
    const following = list.slice(lastWatchedIndex + 1).find((e) => !watchedIds.has(e.id));
    const aired = following !== undefined && isAired(following);
    const announced = following !== undefined && !aired && following.airDate !== null;
    if (!aired && !announced && single === undefined) {
      continue;
    }
    result.push({
      title: candidate.title,
      nextEpisode: aired && following ? toEpisode(following) : null,
      upcomingEpisode: announced && following ? toEpisode(following) : null,
      watchedCount,
      airedCount,
      lastActivityAt: candidate.lastActivity.toISOString(),
      isNowWatching: candidate.titleId === nowWatchingId,
    });
  }
  if (single !== undefined) {
    return result;
  }

  // Zuerst Serien mit nächster Episode (bereits nach Aktivität sortiert), dann nach Termin.
  const upcomingDate = (item: UpNextItem) => item.upcomingEpisode?.airDate ?? "";
  const ready = result.filter((item) => item.nextEpisode !== null);
  const waiting = result
    .filter((item) => item.upcomingEpisode !== null)
    .sort((a, b) => upcomingDate(a).localeCompare(upcomingDate(b)));
  const ordered = [...ready, ...waiting];
  const pinned = ordered.filter((item) => item.isNowWatching);
  const rest = ordered.filter((item) => !item.isNowWatching);
  return [...pinned, ...rest].slice(0, UP_NEXT_LIMIT);
}
