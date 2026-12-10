import { type PrismaClient, TitleType } from "@myseries/db";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";

/**
 * «Zuletzt geschaut» im Profil: was ein User zuletzt geschaut und bewertet hat
 * (GET /users/:username/activity).
 *
 * Quellen und Freigaben (siehe friends/visibility.ts; der Eigentümer sieht alles):
 * - gesehene Episoden (EpisodeProgress) nur mit Stats-Freigabe, wie Fortschritt und
 *   «Schaue ich gerade»;
 * - als «Gesehen» markierte Titel (WatchlistItem.watchedAt) und Bewertungen nur mit
 *   Watchlist-Freigabe, wie Listen und Bewertungen im Profil.
 *
 * Ereignisse zum selben Titel werden zu einem Eintrag zusammengefasst, solange
 * zwischen ihnen höchstens `ACTIVITY_SESSION_GAP_MS` liegen (z. B. drei Folgen am Abend oder eine
 * ganze nachgetragene Staffel samt «Gesehen» und Bewertung).
 */

/** Höchstzahl der Einträge. */
export const ACTIVITY_LIMIT = 30;
/** Abstand, bis zu dem Ereignisse zum selben Titel zusammengefasst werden. */
export const ACTIVITY_SESSION_GAP_MS = 6 * 60 * 60 * 1000;
/** Höchstzahl der Episoden-Zeilen, die pro Abruf gelesen werden. */
const EPISODE_ROW_LIMIT = 1000;
/** Höchstzahl der «Gesehen»- und Bewertungs-Zeilen pro Abruf. */
const ROW_LIMIT = 100;

export interface ActivityEpisode {
  seasonNumber: number;
  episodeNumber: number;
  name: string;
}

export interface Activity {
  /** Stabiler Schlüssel des Eintrags. */
  id: string;
  title: { id: PublicTitleId; type: "tv" | "movie"; name: string; posterPath: string | null };
  /** Zeitpunkt des jüngsten Ereignisses (ISO). */
  at: string;
  /** Gesehene Episoden in diesem Zeitraum (nur mit Stats-Freigabe), sonst `null`. */
  episodes: { count: number; first: ActivityEpisode; last: ActivityEpisode } | null;
  /** Titel wurde als «Gesehen» markiert. */
  finished: boolean;
  /** Bewertung (1–10) aus diesem Zeitraum, sonst `null`. */
  score: number | null;
}

interface TitleRow {
  id: string;
  type: TitleType;
  tmdbId: number;
  name: string;
  posterPath: string | null;
}

export type ActivityEvent = { title: TitleRow; at: Date } & (
  | { kind: "episode"; episode: ActivityEpisode }
  | { kind: "finished" }
  | { kind: "rated"; score: number }
);

const titleSelect = {
  id: true,
  type: true,
  tmdbId: true,
  name: true,
  posterPath: true,
} as const;

function compareEpisodes(a: ActivityEpisode, b: ActivityEpisode): number {
  return a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber;
}

/** Fasst Ereignisse pro Titel zusammen; neueste zuerst. */
export function groupActivity(events: ActivityEvent[], limit: number = ACTIVITY_LIMIT): Activity[] {
  const sorted = [...events].sort((a, b) => b.at.getTime() - a.at.getTime());
  const groups: (Activity & { oldest: number })[] = [];
  const open = new Map<string, Activity & { oldest: number }>();

  for (const event of sorted) {
    const key = event.title.id;
    const time = event.at.getTime();
    let group = open.get(key);
    if (!group || group.oldest - time > ACTIVITY_SESSION_GAP_MS) {
      if (groups.length >= limit) {
        // Neue Einträge würden ohnehin abgeschnitten; bestehende dürfen noch wachsen.
        open.delete(key);
        continue;
      }
      const type = event.title.type === TitleType.TV ? "tv" : "movie";
      group = {
        id: `${key}:${time}`,
        title: {
          id: formatTitleId(type, event.title.tmdbId),
          type,
          name: event.title.name,
          posterPath: event.title.posterPath,
        },
        at: event.at.toISOString(),
        episodes: null,
        finished: false,
        score: null,
        oldest: time,
      };
      groups.push(group);
      open.set(key, group);
    }
    group.oldest = Math.min(group.oldest, time);
    switch (event.kind) {
      case "episode": {
        const episodes = group.episodes;
        if (!episodes) {
          group.episodes = { count: 1, first: event.episode, last: event.episode };
        } else {
          episodes.count += 1;
          if (compareEpisodes(event.episode, episodes.first) < 0) {
            episodes.first = event.episode;
          }
          if (compareEpisodes(event.episode, episodes.last) > 0) {
            episodes.last = event.episode;
          }
        }
        break;
      }
      case "finished":
        group.finished = true;
        break;
      case "rated":
        // Absteigend sortiert: die erste Bewertung ist die jüngste.
        group.score ??= event.score;
        break;
    }
  }

  return groups.map(({ oldest: _oldest, ...entry }) => entry);
}

/**
 * Aktivitäten von `userId`. `episodes`: gesehene Episoden einbeziehen (Stats-Freigabe);
 * `lists`: «Gesehen» und Bewertungen einbeziehen (Watchlist-Freigabe).
 */
export async function getUserActivity(
  prisma: PrismaClient,
  userId: string,
  allowed: { episodes: boolean; lists: boolean },
  limit: number = ACTIVITY_LIMIT,
): Promise<Activity[]> {
  const [episodeRows, watchedRows, ratingRows] = await Promise.all([
    !allowed.episodes
      ? []
      : prisma.episodeProgress.findMany({
          where: { userId },
          orderBy: { watchedAt: "desc" },
          take: EPISODE_ROW_LIMIT,
          select: {
            watchedAt: true,
            episode: {
              select: {
                episodeNumber: true,
                name: true,
                season: { select: { seasonNumber: true, title: { select: titleSelect } } },
              },
            },
          },
        }),
    !allowed.lists
      ? []
      : prisma.watchlistItem.findMany({
          where: { watchlist: { userId }, watchedAt: { not: null } },
          orderBy: { watchedAt: "desc" },
          take: ROW_LIMIT,
          select: { watchedAt: true, title: { select: titleSelect } },
        }),
    !allowed.lists
      ? []
      : prisma.titleRating.findMany({
          where: { userId },
          orderBy: { updatedAt: "desc" },
          take: ROW_LIMIT,
          select: { score: true, updatedAt: true, title: { select: titleSelect } },
        }),
  ]);

  const events: ActivityEvent[] = [
    ...episodeRows.map((row): ActivityEvent => ({
      kind: "episode",
      title: row.episode.season.title,
      at: row.watchedAt,
      episode: {
        seasonNumber: row.episode.season.seasonNumber,
        episodeNumber: row.episode.episodeNumber,
        name: row.episode.name,
      },
    })),
    ...watchedRows.map((row): ActivityEvent => ({
      kind: "finished",
      title: row.title,
      // watchedAt ist dank Filter gesetzt.
      at: row.watchedAt ?? new Date(0),
    })),
    ...ratingRows.map((row): ActivityEvent => ({
      kind: "rated",
      title: row.title,
      at: row.updatedAt,
      score: row.score,
    })),
  ];
  return groupActivity(events, limit);
}
