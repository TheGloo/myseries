import { getPrisma, type PrismaClient } from "@myseries/db";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { CatalogService, registerCatalogRoutes } from "./catalog/index.js";
import type { TmdbClient } from "./tmdb/index.js";

export interface BuildAppOptions {
  /** Logger-Konfiguration; ohne Angabe ist das Logging deaktiviert (z. B. in Tests). */
  logger?: FastifyServerOptions["logger"];
  /**
   * TMDB-Client für die Katalog-Routen (/titles). Ohne Angabe werden die
   * Katalog-Routen nicht registriert (z. B. in Tests, die sie nicht brauchen).
   */
  tmdb?: TmdbClient;
  /** Prisma-Client für den Katalog-Cache; Default ist der gemeinsame Client aus @myseries/db. */
  prisma?: PrismaClient;
  /** Gültigkeit des Katalog-Caches in Stunden (TITLE_CACHE_TTL_HOURS, Default 24). */
  titleCacheTtlHours?: number;
}

/** Pfade, die nie im Log erscheinen dürfen. */
export const redactPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
];

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? false,
  });

  app.get("/health", async () => ({ status: "ok" as const }));

  if (options.tmdb) {
    const catalog = new CatalogService({
      tmdb: options.tmdb,
      prisma: options.prisma ?? getPrisma(),
      cacheTtlHours: options.titleCacheTtlHours,
      onStale: ({ id, error }) =>
        app.log.warn(
          { titleId: id, err: error },
          "TMDB nicht erreichbar, liefere veralteten Eintrag",
        ),
    });
    registerCatalogRoutes(app, catalog);
  }

  return app;
}
