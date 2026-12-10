import { FriendshipStatus, type PrismaClient, TitleType, WatchStatus } from "@myseries/db";
import { decideVisibility } from "../friends/visibility.js";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";
import { getUpNext, type UpNextItem } from "../progress/up-next.js";

/** Höchstzahl der Serien, die zur Auswahl angeboten werden. */
export const NOW_WATCHING_CANDIDATE_LIMIT = 50;

/** Die als «Schaue ich gerade» gewählte Serie mit Fortschritt und nächster Episode. */
export interface NowWatching extends Omit<UpNextItem, "isNowWatching" | "lastActivityAt"> {
  /** Zeitpunkt der Auswahl. */
  since: string;
}

/** Serie, die als «Schaue ich gerade» gewählt werden kann. */
export interface NowWatchingCandidate {
  id: PublicTitleId;
  name: string;
  posterPath: string | null;
}

/**
 * Lädt die gewählte Serie eines Users. `null`, wenn nichts gewählt ist oder die Serie in keiner
 * Watchlist mehr steht (die Auswahl bleibt gespeichert, wird aber nicht mehr angezeigt).
 */
export async function getNowWatching(
  prisma: PrismaClient,
  userId: string,
  now: Date = new Date(),
): Promise<NowWatching | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { nowWatchingTitleId: true, nowWatchingSince: true },
  });
  if (!user?.nowWatchingTitleId) {
    return null;
  }
  const [item] = await getUpNext(prisma, userId, now, { titleId: user.nowWatchingTitleId });
  if (!item) {
    return null;
  }
  return {
    title: item.title,
    nextEpisode: item.nextEpisode,
    upcomingEpisode: item.upcomingEpisode,
    watchedCount: item.watchedCount,
    airedCount: item.airedCount,
    since: (user.nowWatchingSince ?? new Date(0)).toISOString(),
  };
}

/**
 * Serien zur Auswahl: Serien aus den eigenen Watchlists mit Eintrag «Läuft» oder mit gesehenen
 * Episoden, die nicht in allen Listen «Gesehen» sind. Zuletzt aktive zuerst.
 */
export async function getNowWatchingCandidates(
  prisma: PrismaClient,
  userId: string,
): Promise<NowWatchingCandidate[]> {
  const items = await prisma.watchlistItem.findMany({
    where: { watchlist: { userId }, title: { type: TitleType.TV } },
    select: {
      status: true,
      updatedAt: true,
      title: { select: { id: true, tmdbId: true, name: true, posterPath: true } },
    },
  });
  const byTitle = new Map<
    string,
    NowWatchingCandidate & { titleId: string; open: boolean; watching: boolean; activity: number }
  >();
  for (const item of items) {
    const entry = byTitle.get(item.title.id) ?? {
      titleId: item.title.id,
      id: formatTitleId("tv", item.title.tmdbId),
      name: item.title.name,
      posterPath: item.title.posterPath,
      open: false,
      watching: false,
      activity: 0,
    };
    entry.open ||= item.status !== WatchStatus.WATCHED;
    entry.watching ||= item.status === WatchStatus.WATCHING;
    entry.activity = Math.max(entry.activity, item.updatedAt.getTime());
    byTitle.set(item.title.id, entry);
  }
  const open = [...byTitle.values()].filter((entry) => entry.open);
  if (open.length === 0) {
    return [];
  }
  const progress = await prisma.episodeProgress.findMany({
    where: { userId, episode: { season: { titleId: { in: open.map((e) => e.titleId) } } } },
    select: { watchedAt: true, episode: { select: { season: { select: { titleId: true } } } } },
  });
  const started = new Set<string>();
  for (const row of progress) {
    const entry = byTitle.get(row.episode.season.titleId);
    if (entry) {
      started.add(entry.titleId);
      entry.activity = Math.max(entry.activity, row.watchedAt.getTime());
    }
  }
  return open
    .filter((entry) => entry.watching || started.has(entry.titleId))
    .sort((a, b) => b.activity - a.activity || a.name.localeCompare(b.name, "de"))
    .slice(0, NOW_WATCHING_CANDIDATE_LIMIT)
    .map(({ id, name, posterPath }) => ({ id, name, posterPath }));
}

/** Höchstzahl der Freunde in «Freunde schauen gerade». */
export const FRIENDS_NOW_WATCHING_LIMIT = 30;

export interface FriendNowWatching {
  user: { id: string; username: string; displayName: string; avatarUrl: string | null };
  nowWatching: NowWatching;
}

/**
 * «Freunde schauen gerade»: Freunde (ACCEPTED) mit gewählter Serie, deren Statistiken für den
 * User sichtbar sind (Profil und Stats nicht NOBODY, siehe friends/visibility.ts). Zuletzt
 * gewählte zuerst, höchstens `FRIENDS_NOW_WATCHING_LIMIT`.
 */
export async function getFriendsNowWatching(
  prisma: PrismaClient,
  userId: string,
  now: Date = new Date(),
): Promise<FriendNowWatching[]> {
  const friendships = await prisma.friendship.findMany({
    where: {
      status: FriendshipStatus.ACCEPTED,
      OR: [{ requesterId: userId }, { addresseeId: userId }],
    },
    select: { requesterId: true, addresseeId: true },
  });
  const friendIds = friendships.map((f) =>
    f.requesterId === userId ? f.addresseeId : f.requesterId,
  );
  if (friendIds.length === 0) {
    return [];
  }
  const candidates = await prisma.user.findMany({
    where: { id: { in: friendIds }, nowWatchingTitleId: { not: null } },
    select: {
      id: true,
      username: true,
      displayName: true,
      avatarUrl: true,
      profileVisibility: true,
      statsVisibility: true,
      nowWatchingSince: true,
    },
    orderBy: [{ nowWatchingSince: "desc" }, { username: "asc" }],
  });
  const visible = candidates
    .filter((friend) =>
      decideVisibility({
        isSelf: false,
        isFriend: true,
        isAuthenticated: true,
        profileVisibility: friend.profileVisibility,
        areaVisibility: friend.statsVisibility,
        area: "stats",
      }),
    )
    .slice(0, FRIENDS_NOW_WATCHING_LIMIT);
  const entries = await Promise.all(
    visible.map(async (friend) => {
      const nowWatching = await getNowWatching(prisma, friend.id, now);
      return nowWatching
        ? {
            user: {
              id: friend.id,
              username: friend.username,
              displayName: friend.displayName,
              avatarUrl: friend.avatarUrl,
            },
            nowWatching,
          }
        : null;
    }),
  );
  return entries.filter((entry): entry is FriendNowWatching => entry !== null);
}

/** Eintrag von «Freunde schauen das auch» (GET /titles/:id/friends). */
export interface TitleFriend {
  user: { id: string; username: string; displayName: string; avatarUrl: string | null };
  /** Bester Status über alle Listen des Freundes: Läuft vor Gesehen vor Geplant. */
  status: WatchStatus;
  /** Nur mit Stats-Freigabe: Der Freund hat den Titel als «Schaue ich gerade» gewählt. */
  isNowWatching: boolean;
  /** Nur Serien mit Stats-Freigabe: gesehene reguläre Episoden, sonst `null`. */
  watchedEpisodes: number | null;
  /** Bewertung des Freundes (1–10 Punkte), sonst `null`; sichtbar wie die Watchlists. */
  score: number | null;
}

const STATUS_RANK: Record<WatchStatus, number> = {
  [WatchStatus.WATCHING]: 0,
  [WatchStatus.WATCHED]: 1,
  [WatchStatus.PLANNED]: 2,
};

/**
 * Freunde, die den Titel (interne ID) in einer Watchlist haben und ihre Watchlists für Freunde
 * freigeben. Fortschritt und «Schaue ich gerade» kommen nur mit Stats-Freigabe dazu.
 * Sortierung: «Schaue ich gerade», dann nach Status, dann nach Anzeigename.
 */
export async function getTitleFriends(
  prisma: PrismaClient,
  userId: string,
  titleId: string,
): Promise<TitleFriend[]> {
  const friendships = await prisma.friendship.findMany({
    where: {
      status: FriendshipStatus.ACCEPTED,
      OR: [{ requesterId: userId }, { addresseeId: userId }],
    },
    select: { requesterId: true, addresseeId: true },
  });
  const friendIds = friendships.map((f) =>
    f.requesterId === userId ? f.addresseeId : f.requesterId,
  );
  if (friendIds.length === 0) {
    return [];
  }
  const [items, title] = await Promise.all([
    prisma.watchlistItem.findMany({
      where: { titleId, watchlist: { userId: { in: friendIds } } },
      select: {
        status: true,
        watchlist: {
          select: {
            user: {
              select: {
                id: true,
                username: true,
                displayName: true,
                avatarUrl: true,
                profileVisibility: true,
                watchlistVisibility: true,
                statsVisibility: true,
                nowWatchingTitleId: true,
              },
            },
          },
        },
      },
    }),
    prisma.title.findUnique({ where: { id: titleId }, select: { type: true } }),
  ]);
  const visible = (
    user: (typeof items)[number]["watchlist"]["user"],
    area: "watchlists" | "stats",
  ) =>
    decideVisibility({
      isSelf: false,
      isFriend: true,
      isAuthenticated: true,
      profileVisibility: user.profileVisibility,
      areaVisibility: area === "stats" ? user.statsVisibility : user.watchlistVisibility,
      area,
    });

  const byUser = new Map<string, TitleFriend & { stats: boolean }>();
  for (const item of items) {
    const user = item.watchlist.user;
    if (!visible(user, "watchlists")) {
      continue;
    }
    const existing = byUser.get(user.id);
    if (existing) {
      if (STATUS_RANK[item.status] < STATUS_RANK[existing.status]) {
        existing.status = item.status;
      }
      continue;
    }
    const stats = visible(user, "stats");
    byUser.set(user.id, {
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
      },
      status: item.status,
      isNowWatching: stats && user.nowWatchingTitleId === titleId,
      watchedEpisodes: null,
      score: null,
      stats,
    });
  }

  const withStats = [...byUser.values()].filter((entry) => entry.stats).map((e) => e.user.id);
  if (title?.type === TitleType.TV && withStats.length > 0) {
    const counts = await prisma.episodeProgress.groupBy({
      by: ["userId"],
      where: {
        userId: { in: withStats },
        episode: { season: { titleId, seasonNumber: { gt: 0 } } },
      },
      _count: { _all: true },
    });
    const countByUser = new Map(counts.map((row) => [row.userId, row._count._all]));
    for (const id of withStats) {
      const entry = byUser.get(id);
      if (entry) {
        entry.watchedEpisodes = countByUser.get(id) ?? 0;
      }
    }
  }

  if (byUser.size > 0) {
    const ratings = await prisma.titleRating.findMany({
      where: { titleId, userId: { in: [...byUser.keys()] } },
      select: { userId: true, score: true },
    });
    for (const rating of ratings) {
      const entry = byUser.get(rating.userId);
      if (entry) {
        entry.score = rating.score;
      }
    }
  }

  return [...byUser.values()]
    .sort(
      (a, b) =>
        Number(b.isNowWatching) - Number(a.isNowWatching) ||
        STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
        a.user.displayName.localeCompare(b.user.displayName, "de"),
    )
    .map(({ stats: _stats, ...entry }) => entry);
}
