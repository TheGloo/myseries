import { type PrismaClient, getPrisma } from "@myseries/db";

/** Alle Tabellen der App; bei neuen Modellen ergänzen. */
const TABLES = [
  "TitleRating",
  "UserAvatar",
  "Notification",
  "EmailDelivery",
  "TitleAlertSetting",
  "UserAlertPreferences",
  "EpisodeProgress",
  "WatchlistItem",
  "Watchlist",
  "Friendship",
  "PasswordResetToken",
  "Session",
  "User",
  "ContentEvent",
  "Episode",
  "Season",
  "Title",
] as const;

/**
 * Leert alle Tabellen der Test-Datenbank (DATABASE_URL). Läuft nur unter NODE_ENV=test
 * (setzt Vitest automatisch), damit nie versehentlich Entwicklungsdaten gelöscht werden.
 * Voraussetzung: Migrationen sind angewendet (`pnpm --filter @myseries/db migrate:deploy`).
 */
export async function resetDatabase(prisma: PrismaClient = getPrisma()): Promise<void> {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("resetDatabase() ist nur mit NODE_ENV=test erlaubt.");
  }
  const tables = TABLES.map((table) => `"${table}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables} CASCADE`);
}

/**
 * Prüft, ob die Test-DB (DATABASE_URL) erreichbar und migriert ist. In CI (`CI` gesetzt) ist die DB
 * Pflicht: Fehlt sie, wird ein Fehler geworfen, statt die DB-Tests still zu überspringen.
 * Lokal liefert die Funktion `false`, und die Tests werden mit `describe.skipIf` übersprungen.
 */
export async function requireDatabaseInCi(prisma: PrismaClient = getPrisma()): Promise<boolean> {
  const ready = await isDatabaseReady(prisma);
  if (!ready && process.env.CI) {
    throw new Error("Test-DB nicht erreichbar oder nicht migriert (DATABASE_URL prüfen)");
  }
  return ready;
}

async function isDatabaseReady(prisma: PrismaClient): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    return false;
  }
  const timeout = new Promise<false>((resolve) => setTimeout(() => resolve(false), 5_000).unref());
  // Fragt Tabellen mehrerer Migrationen ab (Katalog, Auth, Watchlists/Fortschritt, Freunde, Alerts),
  // damit eine unvollständig migrierte DB auffällt.
  const probe = Promise.all([
    prisma.title.count({ where: { tmdbId: -1 } }),
    prisma.session.count({ where: { id: "" } }),
    prisma.watchlistItem.count({ where: { id: "" } }),
    prisma.episodeProgress.count({ where: { id: "" } }),
    prisma.friendship.count({ where: { id: "" } }),
    prisma.notification.count({ where: { id: "" } }),
    prisma.titleAlertSetting.count({ where: { id: "" } }),
    prisma.userAvatar.count({ where: { userId: "" } }),
    prisma.user.count({ where: { nowWatchingTitleId: "" } }),
    prisma.user.count({ where: { favoriteTitleId: "" } }),
  ])
    .then(() => true)
    .catch(() => false);
  return Promise.race([probe, timeout]);
}
