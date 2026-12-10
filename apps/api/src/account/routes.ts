import type { PrismaClient } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { verifyPassword } from "../auth/password.js";
import { clearSessionCookie } from "../auth/session.js";
import { ApiError, rateLimitedError } from "../http/errors.js";
import { buildAccountExport } from "./export.js";

export interface AccountRoutesOptions {
  prisma: PrismaClient;
  /** Secure-Flag des Session-Cookies (zum Löschen des Cookies nach der Kontolöschung). */
  cookieSecure: boolean;
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;

export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(256),
});

/** Dateiname des Exports, z. B. `myseries-export-anna-2026-12-10.json`. */
export function exportFileName(username: string, now: Date): string {
  return `myseries-export-${username}-${now.toISOString().slice(0, 10)}.json`;
}

/**
 * Konto-Routen unter /me (alle hinter requireAuth):
 * - `GET /me/export`: alle Daten des Kontos als JSON-Datei (Download).
 * - `POST /me/delete` mit `{ password }`: löscht das Konto samt allen Daten (Watchlists,
 *   Fortschritt, Freundschaften, Alerts, Benachrichtigungen, Sessions; per Cascade im Schema)
 *   und das Session-Cookie. Falsches Passwort → `401 INVALID_CREDENTIALS`.
 */
export const accountRoutes: FastifyPluginAsync<AccountRoutesOptions> = async (app, options) => {
  const { prisma, cookieSecure } = options;
  const errorResponseBuilder = () => rateLimitedError();

  app.get(
    "/export",
    {
      config: { rateLimit: { max: 10, timeWindow: FIFTEEN_MINUTES, errorResponseBuilder } },
      preHandler: app.requireAuth,
    },
    async (request, reply) => {
      const user = getAuthUser(request);
      const now = new Date();
      const data = await buildAccountExport(prisma, user.id, now);
      return reply
        .header(
          "content-disposition",
          `attachment; filename="${exportFileName(user.username, now)}"`,
        )
        .header("cache-control", "no-store")
        .type("application/json; charset=utf-8")
        .send(JSON.stringify(data, null, 2));
    },
  );

  app.post(
    "/delete",
    {
      // Schutz gegen Durchprobieren des Passworts mit gestohlener Session.
      config: { rateLimit: { max: 10, timeWindow: FIFTEEN_MINUTES, errorResponseBuilder } },
      preHandler: app.requireAuth,
    },
    async (request, reply) => {
      const current = getAuthUser(request);
      const input = deleteAccountSchema.parse(request.body);

      const stored = await prisma.user.findUnique({
        where: { id: current.id },
        select: { passwordHash: true },
      });
      if (!(await verifyPassword(stored?.passwordHash, input.password))) {
        throw new ApiError(401, "INVALID_CREDENTIALS", "Das Passwort ist falsch.");
      }

      // deleteMany statt delete: Ein paralleler zweiter Request findet nichts mehr und endet
      // trotzdem mit 204 statt mit einem Fehler.
      await prisma.user.deleteMany({ where: { id: current.id } });
      clearSessionCookie(reply, cookieSecure);
      return reply.status(204).send();
    },
  );
};
