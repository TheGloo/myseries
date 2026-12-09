import type { PrismaClient } from "@myseries/db";
import {
  resolveAlertSettings,
  type AlertPreferences,
  type EffectiveAlertSettings,
  type TitleAlertOverrides,
} from "./settings.js";

/** Ein User, der einen Titel in mindestens einer Watchlist hat. */
export interface TitleWatcher {
  userId: string;
  /** Frühester Zeitpunkt, zu dem der Titel in eine Watchlist des Users kam. */
  firstAddedAt: Date;
  settings: EffectiveAlertSettings;
}

/**
 * Lädt für die Titel alle User mit dem Titel in einer ihrer Watchlists (je User genau einmal,
 * auch bei mehreren Listen) samt effektiven Alert-Einstellungen. Ergebnis: titleId → Watchers.
 */
export async function loadTitleWatchers(
  prisma: PrismaClient,
  titleIds: readonly string[],
): Promise<Map<string, TitleWatcher[]>> {
  const result = new Map<string, TitleWatcher[]>();
  if (titleIds.length === 0) {
    return result;
  }
  const ids = [...new Set(titleIds)];

  const items = await prisma.watchlistItem.findMany({
    where: { titleId: { in: ids } },
    select: { titleId: true, addedAt: true, watchlist: { select: { userId: true } } },
  });

  // titleId → userId → frühestes addedAt
  const firstAdded = new Map<string, Map<string, Date>>();
  for (const item of items) {
    let byUser = firstAdded.get(item.titleId);
    if (!byUser) {
      byUser = new Map();
      firstAdded.set(item.titleId, byUser);
    }
    const userId = item.watchlist.userId;
    const current = byUser.get(userId);
    if (!current || item.addedAt < current) {
      byUser.set(userId, item.addedAt);
    }
  }

  const userIds = [...new Set(items.map((item) => item.watchlist.userId))];
  if (userIds.length === 0) {
    return result;
  }

  const [preferences, titleSettings] = await Promise.all([
    prisma.userAlertPreferences.findMany({
      where: { userId: { in: userIds } },
      select: {
        userId: true,
        newSeason: true,
        newEpisode: true,
        releaseDate: true,
        emailEnabled: true,
        reminderDaysBefore: true,
      },
    }),
    prisma.titleAlertSetting.findMany({
      where: { userId: { in: userIds }, titleId: { in: ids } },
      select: {
        userId: true,
        titleId: true,
        enabled: true,
        newSeason: true,
        newEpisode: true,
        releaseDate: true,
        reminderOverride: true,
        reminderDaysBefore: true,
      },
    }),
  ]);

  const prefsByUser = new Map<string, AlertPreferences>(
    preferences.map(({ userId, ...prefs }) => [userId, prefs]),
  );
  const overridesByKey = new Map<string, TitleAlertOverrides>(
    titleSettings.map(({ userId, titleId, ...overrides }) => [`${userId}:${titleId}`, overrides]),
  );

  for (const [titleId, byUser] of firstAdded) {
    const watchers: TitleWatcher[] = [];
    for (const [userId, firstAddedAt] of byUser) {
      watchers.push({
        userId,
        firstAddedAt,
        settings: resolveAlertSettings(
          prefsByUser.get(userId),
          overridesByKey.get(`${userId}:${titleId}`),
        ),
      });
    }
    result.set(titleId, watchers);
  }
  return result;
}
