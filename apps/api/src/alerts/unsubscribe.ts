import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma, type PrismaClient } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { ApiError, rateLimitedError } from "../http/errors.js";

/**
 * Fester Schlüssel ausserhalb von production (ALERTS_UNSUBSCRIBE_SECRET fehlt). In production
 * verhindert die Env-Validierung den Start ohne eigenen Schlüssel.
 */
export const DEV_UNSUBSCRIBE_SECRET = "myseries-dev-unsubscribe-secret-nicht-fuer-production";

/** Zweck im signierten Inhalt: Tokens anderer Zwecke sind hier nie gültig. */
export const UNSUBSCRIBE_PURPOSE = "alerts-email-unsubscribe";

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Wählt den Schlüssel aus der Umgebung (Entwicklungsschlüssel nur ausserhalb von production). */
export function resolveUnsubscribeSecret(secret: string | undefined): string {
  return secret ?? DEV_UNSUBSCRIBE_SECRET;
}

function sign(secret: string, userId: string): Buffer {
  return createHmac("sha256", secret).update(`${UNSUBSCRIBE_PURPOSE}:${userId}`).digest();
}

/** Abmeldetoken `{userId}.{HMAC-SHA256(purpose:userId) base64url}`; unbefristet gültig. */
export function createUnsubscribeToken(secret: string, userId: string): string {
  if (!USER_ID_PATTERN.test(userId)) {
    throw new Error("Ungültige User-ID für das Abmeldetoken");
  }
  return `${userId}.${sign(secret, userId).toString("base64url")}`;
}

/** Prüft ein Abmeldetoken (timing-safe) und liefert die User-ID oder null. */
export function verifyUnsubscribeToken(secret: string, token: string): string | null {
  const separator = token.indexOf(".");
  if (separator <= 0) {
    return null;
  }
  const userId = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  if (!USER_ID_PATTERN.test(userId) || !SIGNATURE_PATTERN.test(signature)) {
    return null;
  }
  const expected = sign(secret, userId);
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }
  return userId;
}

/** Link zur Abmeldeseite im Frontend (Bestätigung per Button, kein Abmelden per GET). */
export function unsubscribeLink(webUrl: string, token: string): string {
  return `${webUrl.replace(/\/+$/, "")}/email-abmelden?token=${encodeURIComponent(token)}`;
}

export const unsubscribeBodySchema = z.object({
  token: z.string().min(1).max(200),
});

function invalidToken(): ApiError {
  return new ApiError(400, "INVALID_TOKEN", "Der Abmeldelink ist ungültig.");
}

export interface UnsubscribeRoutesOptions {
  prisma: PrismaClient;
  /** ALERTS_UNSUBSCRIBE_SECRET (bzw. Entwicklungsschlüssel). */
  secret: string;
}

/**
 * `POST /alerts/unsubscribe {token}` ohne Session: schaltet E-Mail-Benachrichtigungen des Users
 * aus (204). Ungültiges Token 400, höchstens 10 Anfragen pro IP in 15 Minuten. Das Token steht
 * nur im Body und wird nie geloggt.
 */
export const unsubscribeRoutes: FastifyPluginAsync<UnsubscribeRoutesOptions> = async (
  app,
  options,
) => {
  const { prisma, secret } = options;
  const errorResponseBuilder = () => rateLimitedError();

  app.post(
    "/alerts/unsubscribe",
    { config: { rateLimit: { max: 10, timeWindow: FIFTEEN_MINUTES, errorResponseBuilder } } },
    async (request, reply) => {
      const parsed = unsubscribeBodySchema.safeParse(request.body);
      const userId = parsed.success ? verifyUnsubscribeToken(secret, parsed.data.token) : null;
      if (userId === null) {
        throw invalidToken();
      }

      try {
        await prisma.userAlertPreferences.upsert({
          where: { userId },
          create: { userId, emailEnabled: false },
          update: { emailEnabled: false },
        });
      } catch (error) {
        // User inzwischen gelöscht (Fremdschlüssel): Link ist nicht mehr gültig.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
          throw invalidToken();
        }
        throw error;
      }
      request.log.info({ event: "alerts.email_unsubscribed", userId }, "E-Mail-Alerts abbestellt");
      return reply.status(204).send();
    },
  );
};
