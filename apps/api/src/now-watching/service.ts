import { type PrismaClient, TitleType, WatchStatus } from "@myseries/db";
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
