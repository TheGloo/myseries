import { type PrismaClient, getPrisma } from "@myseries/db";

/** Alle Tabellen der App; bei neuen Modellen ergänzen. */
const TABLES = ["PasswordResetToken", "Session", "User", "Episode", "Season", "Title"] as const;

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
