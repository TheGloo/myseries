import { PrismaClient } from "@prisma/client";

export * from "@prisma/client";

const globalForPrisma = globalThis as typeof globalThis & {
  __myseriesPrisma?: PrismaClient;
};

/**
 * Liefert den gemeinsamen Prisma-Client (Singleton).
 * Im Entwicklungsmodus wird die Instanz an globalThis gehängt, damit Hot-Reload
 * keine zusätzlichen Datenbankverbindungen öffnet.
 */
export function getPrisma(): PrismaClient {
  if (!globalForPrisma.__myseriesPrisma) {
    globalForPrisma.__myseriesPrisma = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return globalForPrisma.__myseriesPrisma;
}

export const prisma: PrismaClient = getPrisma();
