import { type PrismaClient, TitleType } from "@myseries/db";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";

/** Version des Exportformats; bei inkompatiblen Änderungen erhöhen. */
export const EXPORT_FORMAT_VERSION = 1;

interface TitleRef {
  type: TitleType;
  tmdbId: number;
  name: string;
}

interface ExportTitle {
  id: PublicTitleId;
  type: "movie" | "tv";
  name: string;
}

function exportTitle(title: TitleRef): ExportTitle {
  const type = title.type === TitleType.MOVIE ? "movie" : "tv";
  return { id: formatTitleId(type, title.tmdbId), type, name: title.name };
}

const titleSelect = { type: true, tmdbId: true, name: true } as const;

/**
 * Datenexport eines Users (Auskunft nach nDSG/DSGVO): alle gespeicherten Daten des Kontos als
 * JSON, ohne Geheimnisse (kein Passwort-Hash, keine Session- oder Reset-Tokens). Katalogdaten
 * (Titel, Episoden) erscheinen nur als Referenz mit Name und öffentlicher ID.
 */
export async function buildAccountExport(
  prisma: PrismaClient,
  userId: string,
  now: Date = new Date(),
) {
  const [
    user,
    watchlists,
    progress,
    friendships,
    alertPreferences,
    titleAlertSettings,
    notifications,
    activeSessions,
    ratings,
  ] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        email: true,
        username: true,
        displayName: true,
        avatarUrl: true,
        createdAt: true,
        updatedAt: true,
        profileVisibility: true,
        watchlistVisibility: true,
        statsVisibility: true,
      },
    }),
    prisma.watchlist.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      select: {
        name: true,
        isDefault: true,
        createdAt: true,
        items: {
          orderBy: { addedAt: "asc" },
          select: {
            status: true,
            addedAt: true,
            watchedAt: true,
            title: { select: titleSelect },
          },
        },
      },
    }),
    prisma.episodeProgress.findMany({
      where: { userId },
      orderBy: { watchedAt: "asc" },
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
    prisma.friendship.findMany({
      where: { OR: [{ requesterId: userId }, { addresseeId: userId }] },
      orderBy: { createdAt: "asc" },
      select: {
        requesterId: true,
        status: true,
        createdAt: true,
        respondedAt: true,
        requester: { select: { username: true, displayName: true } },
        addressee: { select: { username: true, displayName: true } },
      },
    }),
    prisma.userAlertPreferences.findUnique({
      where: { userId },
      select: {
        newSeason: true,
        newEpisode: true,
        releaseDate: true,
        emailEnabled: true,
        reminderDaysBefore: true,
        updatedAt: true,
      },
    }),
    prisma.titleAlertSetting.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: {
        enabled: true,
        newSeason: true,
        newEpisode: true,
        releaseDate: true,
        reminderOverride: true,
        reminderDaysBefore: true,
        updatedAt: true,
        title: { select: titleSelect },
      },
    }),
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: {
        kind: true,
        eventDate: true,
        payload: true,
        readAt: true,
        createdAt: true,
        emailedAt: true,
        title: { select: titleSelect },
      },
    }),
    prisma.session.count({ where: { userId, expiresAt: { gt: now } } }),
    prisma.titleRating.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      select: { stars: true, createdAt: true, updatedAt: true, title: { select: titleSelect } },
    }),
  ]);

  return {
    format: "myseries-export",
    version: EXPORT_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    account: {
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      privacy: {
        profileVisibility: user.profileVisibility,
        watchlistVisibility: user.watchlistVisibility,
        statsVisibility: user.statsVisibility,
      },
      activeSessions,
    },
    watchlists: watchlists.map((list) => ({
      name: list.name,
      isDefault: list.isDefault,
      createdAt: list.createdAt,
      items: list.items.map((item) => ({
        title: exportTitle(item.title),
        status: item.status,
        addedAt: item.addedAt,
        watchedAt: item.watchedAt,
      })),
    })),
    watchedEpisodes: progress.map((row) => ({
      title: exportTitle(row.episode.season.title),
      seasonNumber: row.episode.season.seasonNumber,
      episodeNumber: row.episode.episodeNumber,
      episodeName: row.episode.name,
      watchedAt: row.watchedAt,
    })),
    friendships: friendships.map((friendship) => {
      const outgoing = friendship.requesterId === userId;
      const other = outgoing ? friendship.addressee : friendship.requester;
      return {
        username: other.username,
        displayName: other.displayName,
        direction: outgoing ? "outgoing" : "incoming",
        status: friendship.status,
        createdAt: friendship.createdAt,
        respondedAt: friendship.respondedAt,
      };
    }),
    alerts: {
      preferences: alertPreferences,
      titles: titleAlertSettings.map(({ title, ...setting }) => ({
        title: exportTitle(title),
        ...setting,
      })),
    },
    notifications: notifications.map(({ title, ...notification }) => ({
      title: exportTitle(title),
      ...notification,
    })),
    ratings: ratings.map(({ title, ...rating }) => ({ title: exportTitle(title), ...rating })),
  };
}

export type AccountExport = Awaited<ReturnType<typeof buildAccountExport>>;
