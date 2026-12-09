import type { PrismaClient } from "@myseries/db";
import type { FastifyPluginAsync, FastifyRequest, preHandlerAsyncHookHandler } from "fastify";
import { z } from "zod";
import { ApiError, rateLimitedError } from "../http/errors.js";
import type { MailMessage } from "../mail/mailer.js";
import { hashPassword } from "./password.js";
import { generateToken, hashToken } from "./session.js";

export interface PasswordResetRoutesOptions {
  prisma: PrismaClient;
  /** Basis-URL des Frontends für den Link in der Mail. */
  webUrl: string;
}

export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

export const resetRequestSchema = z.object({
  email: z.string().trim().toLowerCase().min(1).max(254),
});

export const resetConfirmSchema = z.object({
  token: z.string().min(1).max(200),
  password: z
    .string()
    .min(10, "Das Passwort muss mindestens 10 Zeichen lang sein.")
    .max(256, "Das Passwort darf höchstens 256 Zeichen lang sein."),
});

function invalidToken(): ApiError {
  return new ApiError(
    400,
    "INVALID_TOKEN",
    "Der Link ist ungültig oder abgelaufen. Bitte fordere einen neuen an.",
  );
}

function emailKey(request: FastifyRequest): string | undefined {
  const body = request.body as { email?: unknown } | undefined;
  return typeof body?.email === "string" ? body.email.trim().toLowerCase() : undefined;
}

export function resetLink(webUrl: string, token: string): string {
  return `${webUrl.replace(/\/+$/, "")}/passwort-neu?token=${encodeURIComponent(token)}`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function resetMail(to: string, link: string): MailMessage {
  const text = [
    "Hallo",
    "",
    "Du hast ein neues Passwort für dein MySeries-Konto angefordert.",
    "Über diesen Link kannst du innerhalb von 60 Minuten ein neues Passwort setzen:",
    "",
    link,
    "",
    "Falls du das nicht warst, kannst du diese E-Mail ignorieren. Dein Passwort bleibt unverändert.",
  ].join("\n");
  const html = [
    "<p>Hallo</p>",
    "<p>Du hast ein neues Passwort für dein MySeries-Konto angefordert.",
    "Über diesen Link kannst du innerhalb von 60 Minuten ein neues Passwort setzen:</p>",
    `<p><a href="${escapeHtml(link)}">Neues Passwort setzen</a></p>`,
    "<p>Falls du das nicht warst, kannst du diese E-Mail ignorieren. Dein Passwort bleibt unverändert.</p>",
  ].join("\n");
  return { to, subject: "MySeries: Passwort zurücksetzen", text, html };
}

/**
 * Passwort vergessen: `POST /request` (immer 202, ohne Enumeration) und `POST /confirm`.
 * Tokens: 32 Byte Zufall, in der DB nur als SHA-256, 60 Minuten gültig, einmal verwendbar.
 */
export const passwordResetRoutes: FastifyPluginAsync<PasswordResetRoutesOptions> = async (
  app,
  options,
) => {
  const { prisma, webUrl } = options;
  const errorResponseBuilder = () => rateLimitedError();

  // Zusätzlich zum IP-Limit: höchstens 3 Anfragen pro E-Mail und Stunde.
  const requestByEmail = app.createRateLimit({
    max: 3,
    timeWindow: ONE_HOUR,
    keyGenerator: (request) => `password-reset-email:${emailKey(request) ?? ""}`,
  });
  const limitRequestByEmail: preHandlerAsyncHookHandler = async (request, reply) => {
    if (emailKey(request) === undefined) {
      return;
    }
    const result = await requestByEmail(request);
    if (!result.isAllowed && result.isExceeded) {
      reply.header("retry-after", result.ttlInSeconds);
      throw rateLimitedError();
    }
  };

  app.post(
    "/request",
    {
      config: { rateLimit: { max: 5, timeWindow: ONE_HOUR, errorResponseBuilder } },
      preHandler: limitRequestByEmail,
    },
    async (request, reply) => {
      const input = resetRequestSchema.parse(request.body);

      const user = await prisma.user.findUnique({
        where: { email: input.email },
        select: { id: true, email: true },
      });

      if (user) {
        const token = generateToken();
        const now = new Date();
        await prisma.$transaction([
          // Ältere, noch offene Tokens werden ungültig: nur der neueste Link funktioniert.
          prisma.passwordResetToken.updateMany({
            where: { userId: user.id, usedAt: null },
            data: { usedAt: now },
          }),
          prisma.passwordResetToken.create({
            data: {
              userId: user.id,
              tokenHash: hashToken(token),
              expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MS),
            },
          }),
        ]);

        // Nicht abwarten: Die Antwortzeit soll nicht verraten, ob eine Mail verschickt wurde.
        // Fehler beim Versand werden nur geloggt und ändern die Antwort nicht.
        app.mailer.send(resetMail(user.email, resetLink(webUrl, token))).catch((error: unknown) => {
          request.log.error(
            { err: error, userId: user.id },
            "Passwort-Reset-Mail konnte nicht gesendet werden",
          );
        });
      }

      return reply.status(202).send();
    },
  );

  app.post(
    "/confirm",
    { config: { rateLimit: { max: 10, timeWindow: FIFTEEN_MINUTES, errorResponseBuilder } } },
    async (request, reply) => {
      const input = resetConfirmSchema.parse(request.body);

      const resetToken = await prisma.passwordResetToken.findUnique({
        where: { tokenHash: hashToken(input.token) },
        select: { id: true, userId: true, expiresAt: true, usedAt: true },
      });
      if (!resetToken || resetToken.usedAt || resetToken.expiresAt.getTime() <= Date.now()) {
        throw invalidToken();
      }

      const passwordHash = await hashPassword(input.password);
      const now = new Date();

      await prisma.$transaction(async (tx) => {
        // Bedingtes Update: Bei gleichzeitigen Bestätigungen gewinnt genau eine.
        const claimed = await tx.passwordResetToken.updateMany({
          where: { id: resetToken.id, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        if (claimed.count !== 1) {
          throw invalidToken();
        }
        await tx.passwordResetToken.updateMany({
          where: { userId: resetToken.userId, usedAt: null },
          data: { usedAt: now },
        });
        await tx.user.update({ where: { id: resetToken.userId }, data: { passwordHash } });
        // Alle bestehenden Sessions abmelden (z. B. die eines Angreifers).
        await tx.session.deleteMany({ where: { userId: resetToken.userId } });
      });

      return reply.status(204).send();
    },
  );
};
