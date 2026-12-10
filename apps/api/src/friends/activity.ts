import { FriendshipStatus, type PrismaClient, TitleType, type Visibility } from "@myseries/db";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";
import { decideVisibility } from "./visibility.js";

/**
 * «Aktivitäten»: was Freunde zuletzt geschaut haben (GET /friends/activity).
 *
 * Quellen und Freigaben (siehe friends/visibility.ts):
 * - gesehene Episoden (EpisodeProgress) nur mit Stats-Freigabe, wie Fortschritt und
 *   «Schaue ich gerade»;
 * - als «Gesehen» markierte Titel (WatchlistItem.watchedAt) und Bewertungen nur mit
 *   Watchlist-Freigabe, wie Listen und Bewertungen im Profil.
 *
 * Ereignisse desselben Freundes zum selben Titel werden zu einem Eintrag zusammengefasst, solange
 * zwischen ihnen höchstens `ACTIVITY_SESSION_GAP_MS` liegen (z. B. drei Folgen am Abend oder eine
 * ganze nachgetragene Staffel samt «Gesehen» und Bewertung).
 */

/** Höchstzahl der Einträge im Feed. */
export const FRIENDS_ACTIVITY_LIMIT = 40;
/** Abstand, bis zu dem Ereignisse zum selben Titel zusammengefasst werden. */
export const ACTIVITY_SESSION_GAP_MS = 6 * 60 * 60 * 1000;
/** Höchstzahl der Episoden-Zeilen, die pro Abruf gelesen werden. */
const EPISODE_ROW_LIMIT = 2000;
/** Höchstzahl der «Gesehen»- und Bewertungs-Zeilen pro Abruf. */
const ROW_LIMIT = 200;

export interface ActivityEpisode {
  seasonNumber: number;
  episodeNumber: number;
  name: string;
}

export interface FriendActivity {
  /** Stabiler Schlüssel des Eintrags. */
  id: string;
  user: { id: string; username: string; displayName: string; avatarUrl: string | null };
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

type ActivityEvent = { userId: string; title: TitleRow; at: Date } & (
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

/** Fasst nach Zeit absteigend sortierte Ereignisse pro Freund und Titel zusammen. */
export function groupActivity(
  events: ActivityEvent[],
  users: Map<string, FriendActivity["user"]>,
  limit: number = FRIENDS_ACTIVITY_LIMIT,
): FriendActivity[] {
  const sorted = [...events].sort((a, b) => b.at.getTime() - a.at.getTime());
  const groups: (FriendActivity & { oldest: number })[] = [];
  const open = new Map<string, FriendActivity & { oldest: number }>();

  for (const event of sorted) {
    const user = users.get(event.userId);
    if (!user) {
      continue;
    }
    const key = `${event.userId}:${event.title.id}`;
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
        user,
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

/** IDs aller Freunde (ACCEPTED, Richtung egal). */
async function friendIdsOf(prisma: PrismaClient, userId: string): Promise<string[]> {
  const friendships = await prisma.friendship.findMany({
    where: {
      status: FriendshipStatus.ACCEPTED,
      OR: [{ requesterId: userId }, { addresseeId: userId }],
    },
    select: { requesterId: true, addresseeId: true },
  });
  return friendships.map((f) => (f.requesterId === userId ? f.addresseeId : f.requesterId));
}

export async function getFriendsActivity(
  prisma: PrismaClient,
  userId: string,
  limit: number = FRIENDS_ACTIVITY_LIMIT,
): Promise<FriendActivity[]> {
  const friendIds = await friendIdsOf(prisma, userId);
  if (friendIds.length === 0) {
    return [];
  }
  const friends = await prisma.user.findMany({
    where: { id: { in: friendIds } },
    select: {
      id: true,
      username: true,
      displayName: true,
      avatarUrl: true,
      profileVisibility: true,
      watchlistVisibility: true,
      statsVisibility: true,
    },
  });
  const allows = (profile: Visibility, area: "watchlists" | "stats", areaVisibility: Visibility) =>
    decideVisibility({
      isSelf: false,
      isFriend: true,
      isAuthenticated: true,
      profileVisibility: profile,
      areaVisibility,
      area,
    });
  const statsIds = friends
    .filter((f) => allows(f.profileVisibility, "stats", f.statsVisibility))
    .map((f) => f.id);
  const listIds = friends
    .filter((f) => allows(f.profileVisibility, "watchlists", f.watchlistVisibility))
    .map((f) => f.id);
  if (statsIds.length === 0 && listIds.length === 0) {
    return [];
  }

  const [episodeRows, watchedRows, ratingRows] = await Promise.all([
    statsIds.length === 0
      ? []
      : prisma.episodeProgress.findMany({
          where: { userId: { in: statsIds } },
          orderBy: { watchedAt: "desc" },
          take: EPISODE_ROW_LIMIT,
          select: {
            userId: true,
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
    listIds.length === 0
      ? []
      : prisma.watchlistItem.findMany({
          where: { watchlist: { userId: { in: listIds } }, watchedAt: { not: null } },
          orderBy: { watchedAt: "desc" },
          take: ROW_LIMIT,
          select: {
            watchedAt: true,
            watchlist: { select: { userId: true } },
            title: { select: titleSelect },
          },
        }),
    listIds.length === 0
      ? []
      : prisma.titleRating.findMany({
          where: { userId: { in: listIds } },
          orderBy: { updatedAt: "desc" },
          take: ROW_LIMIT,
          select: { userId: true, score: true, updatedAt: true, title: { select: titleSelect } },
        }),
  ]);

  const events: ActivityEvent[] = [
    ...episodeRows.map((row): ActivityEvent => ({
      kind: "episode",
      userId: row.userId,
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
      userId: row.watchlist.userId,
      title: row.title,
      // watchedAt ist dank Filter gesetzt.
      at: row.watchedAt ?? new Date(0),
    })),
    ...ratingRows.map((row): ActivityEvent => ({
      kind: "rated",
      userId: row.userId,
      title: row.title,
      at: row.updatedAt,
      score: row.score,
    })),
  ];

  const users = new Map(
    friends.map((f) => [
      f.id,
      { id: f.id, username: f.username, displayName: f.displayName, avatarUrl: f.avatarUrl },
    ]),
  );
  return groupActivity(events, users, limit);
}
