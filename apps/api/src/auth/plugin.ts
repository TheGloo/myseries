import type { PrismaClient } from "@myseries/db";
import type { preHandlerAsyncHookHandler } from "fastify";
import fp from "fastify-plugin";
import { ApiError } from "../http/errors.js";
import { getDummyHash } from "./password.js";
import { type PublicUser, SESSION_COOKIE_NAME, SessionService } from "./session.js";

declare module "fastify" {
  interface FastifyInstance {
    sessions: SessionService;
    /**
     * preHandler für geschützte Routen: setzt `request.user` oder antwortet mit 401.
     * Verwendung: `app.get("/x", { preHandler: app.requireAuth }, handler)`.
     */
    requireAuth: preHandlerAsyncHookHandler;
    /**
     * preHandler für Routen mit optionaler Session: setzt `request.user` bei gültiger Session,
     * sonst bleibt er `null` (kein 401). Viewer-ID im Handler über `getViewerId(request)`.
     */
    optionalAuth: preHandlerAsyncHookHandler;
  }

  interface FastifyRequest {
    /** Angemeldeter User; nur hinter `requireAuth` garantiert gesetzt. */
    user: PublicUser | null;
  }
}

export interface AuthPluginOptions {
  prisma: PrismaClient;
}

/** Stellt `app.sessions`, `app.requireAuth` und `request.user` für die ganze App bereit. */
export const authPlugin = fp<AuthPluginOptions>(
  async (app, options) => {
    const sessions = new SessionService(options.prisma);

    app.decorate("sessions", sessions);
    app.decorateRequest("user", null);

    const requireAuth: preHandlerAsyncHookHandler = async (request) => {
      const token = request.cookies[SESSION_COOKIE_NAME];
      const user = token ? await sessions.findUser(token) : null;
      if (!user) {
        throw new ApiError(401, "UNAUTHENTICATED", "Nicht angemeldet.");
      }
      request.user = user;
    };
    app.decorate("requireAuth", requireAuth);

    const optionalAuth: preHandlerAsyncHookHandler = async (request) => {
      const token = request.cookies[SESSION_COOKIE_NAME];
      request.user = token ? await sessions.findUser(token) : null;
    };
    app.decorate("optionalAuth", optionalAuth);

    // Dummy-Hash vorab berechnen, damit schon der erste Login mit unbekannter E-Mail
    // nicht messbar länger dauert.
    await getDummyHash();
  },
  { name: "myseries-auth", dependencies: ["@fastify/cookie"] },
);

/** Liefert den angemeldeten User; nur in Handlern hinter `requireAuth` verwenden. */
export function getAuthUser(request: { user: PublicUser | null }): PublicUser {
  if (!request.user) {
    throw new ApiError(401, "UNAUTHENTICATED", "Nicht angemeldet.");
  }
  return request.user;
}

/** ID des Betrachters hinter `optionalAuth`; anonym `null`. */
export function getViewerId(request: { user: PublicUser | null }): string | null {
  return request.user?.id ?? null;
}
