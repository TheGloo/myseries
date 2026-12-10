import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import { type PrismaClient, getPrisma } from "@myseries/db";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { accountRoutes } from "./account/index.js";
import { alertRoutes } from "./alerts/index.js";
import { avatarRoutes } from "./avatars/index.js";
import { DEV_UNSUBSCRIBE_SECRET, unsubscribeRoutes } from "./alerts/unsubscribe.js";
import { authPlugin } from "./auth/plugin.js";
import { authRoutes } from "./auth/routes.js";
import { favoriteRoutes } from "./favorite/index.js";
import { meRoutes } from "./routes/me.js";
import { notificationRoutes } from "./notifications/index.js";
import { nowWatchingRoutes } from "./now-watching/index.js";
import { ratingRoutes } from "./ratings/index.js";
import { friendsRoutes } from "./friends/routes.js";
import { CatalogService, registerCatalogRoutes } from "./catalog/index.js";
import type { TrustProxy } from "./env.js";
import { createCsrfProtection, installJsonParser } from "./http/csrf.js";
import { clientIpKey, digestProxySecret } from "./http/client-ip.js";
import { createErrorHandler, notFoundHandler } from "./http/errors.js";
import { ConsoleMailer, type Mailer } from "./mail/mailer.js";
import { progressRoutes } from "./progress/index.js";
import { recapRoutes } from "./recap/index.js";
import type { TmdbClient } from "./tmdb/index.js";
import { upcomingRoutes } from "./upcoming/index.js";
import { usersRoutes } from "./users/index.js";
import { watchlistRoutes } from "./watchlists/index.js";

export interface AppConfig {
  /** Origin des Frontends (CSRF-Prüfung). */
  webUrl: string;
  /** Secure-Flag am Session-Cookie. */
  cookieSecure: boolean;
  /** Fastify `trustProxy` (beeinflusst request.ip und damit die Rate-Limits). */
  trustProxy: TrustProxy;
  /** Schlüssel der Abmeldelinks in Alert-Mails (ALERTS_UNSUBSCRIBE_SECRET). */
  unsubscribeSecret: string;
  /**
   * Gemeinsames Secret mit dem Web-Proxy (PROXY_SECRET). Nur mit passendem
   * x-myseries-proxy-secret gilt x-myseries-client-ip als Client-IP für Rate-Limits.
   */
  proxySecret?: string;
  /**
   * NODE_ENV=production: 5xx-Antworten enthalten weder message noch stack. Default aus
   * process.env.NODE_ENV, damit eine fehlende Angabe in Produktion keine Interna preisgibt.
   */
  production: boolean;
}

export const defaultAppConfig: AppConfig = {
  webUrl: "http://localhost:3000",
  cookieSecure: true,
  trustProxy: false,
  unsubscribeSecret: DEV_UNSUBSCRIBE_SECRET,
  production: process.env.NODE_ENV === "production",
};

export interface BuildAppOptions {
  /** Logger-Konfiguration; ohne Angabe ist das Logging deaktiviert (z. B. in Tests). */
  logger?: FastifyServerOptions["logger"];
  config?: Partial<AppConfig>;
  /**
   * TMDB-Client für die Katalog-Routen (/titles). Ohne Angabe werden die
   * Katalog-Routen nicht registriert (z. B. in Tests, die sie nicht brauchen).
   */
  tmdb?: TmdbClient;
  /** Prisma-Client (Auth und Katalog-Cache); Default ist der gemeinsame Client aus @myseries/db. */
  prisma?: PrismaClient;
  /** Gültigkeit des Katalog-Caches in Stunden (TITLE_CACHE_TTL_HOURS, Default 24). */
  titleCacheTtlHours?: number;
  /** Mail-Versand (`app.mailer`); Default gibt Mails nur ins Log aus (ConsoleMailer). */
  mailer?: Mailer;
}

/** Pfade, die nie im Log erscheinen dürfen. */
export const redactPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
];

/**
 * Fastify akzeptiert zur Laufzeit auch eine Hop-Anzahl, die Typen aber nicht. Die Funktion
 * entspricht exakt der Fastify-Semantik für Zahlen (den ersten n Hops vertrauen).
 */
function toFastifyTrustProxy(
  value: TrustProxy,
): boolean | string[] | ((address: string, hop: number) => boolean) {
  if (typeof value === "number") {
    return (_address, hop) => hop < value;
  }
  return value;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const config: AppConfig = { ...defaultAppConfig, ...options.config };
  const prisma = options.prisma ?? getPrisma();

  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: toFastifyTrustProxy(config.trustProxy),
  });

  installJsonParser(app);
  app.setErrorHandler(createErrorHandler({ production: config.production }));
  app.setNotFoundHandler(notFoundHandler);

  app.addHook("onRequest", createCsrfProtection(config.webUrl));

  app.decorate("proxySecretDigest", digestProxySecret(config.proxySecret));
  app.decorate("mailer", options.mailer ?? new ConsoleMailer((line) => app.log.info(line)));

  void app.register(cookie);
  // Gilt für alle IP-basierten Limits (config.rateLimit der Routen); siehe http/client-ip.ts.
  void app.register(rateLimit, { global: false, keyGenerator: clientIpKey });
  void app.register(authPlugin, { prisma });

  app.get("/health", async () => ({ status: "ok" as const }));

  void app.register(authRoutes, {
    prefix: "/auth",
    prisma,
    cookieSecure: config.cookieSecure,
    webUrl: config.webUrl,
  });
  void app.register(meRoutes, { prefix: "/me", prisma });
  void app.register(accountRoutes, { prefix: "/me", prisma, cookieSecure: config.cookieSecure });
  void app.register(friendsRoutes, { prisma });
  void app.register(usersRoutes, { prisma });
  void app.register(avatarRoutes, { prisma });

  const catalog = options.tmdb
    ? new CatalogService({
        tmdb: options.tmdb,
        prisma,
        cacheTtlHours: options.titleCacheTtlHours,
        onStale: ({ id, error }) =>
          app.log.warn(
            { titleId: id, err: error },
            "TMDB nicht erreichbar, liefere veralteten Eintrag",
          ),
      })
    : undefined;
  if (catalog) {
    // Über register (nicht direkt auf app), damit die Routen erst nach @fastify/rate-limit
    // angelegt werden; sonst greift dessen onRoute-Hook für config.rateLimit nicht.
    void app.register(async (instance) => registerCatalogRoutes(instance, catalog));
  }

  void app.register(watchlistRoutes, { prisma, catalog });
  void app.register(progressRoutes, { prefix: "/me/progress", prisma });
  void app.register(upcomingRoutes, { prisma });
  void app.register(nowWatchingRoutes, { prisma });
  void app.register(favoriteRoutes, { prisma });
  void app.register(ratingRoutes, { prisma });
  void app.register(recapRoutes, { prisma });
  void app.register(alertRoutes, { prisma });
  void app.register(unsubscribeRoutes, { prisma, secret: config.unsubscribeSecret });
  void app.register(notificationRoutes, { prisma });

  return app;
}
