import { type PrismaClient, Prisma, Visibility } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { SESSION_COOKIE_NAME, hashToken, publicUserSelect } from "../auth/session.js";
import { ApiError, rateLimitedError } from "../http/errors.js";

export interface MeRoutesOptions {
  prisma: PrismaClient;
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;

function usernameTaken(): ApiError {
  return new ApiError(409, "USERNAME_TAKEN", "Dieser Benutzername ist bereits vergeben.");
}

const avatarUrlSchema = z
  .string()
  .trim()
  .max(2048, "Die Avatar-URL darf höchstens 2048 Zeichen lang sein.")
  .refine((value) => {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  }, "Die Avatar-URL muss eine gültige https-URL sein.");

export const updateProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, "Der Anzeigename darf nicht leer sein.")
    .max(50, "Der Anzeigename darf höchstens 50 Zeichen lang sein.")
    .optional(),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(
      z
        .string()
        .regex(
          /^[a-z0-9_]{3,30}$/,
          "Benutzername: 3–30 Zeichen, nur Buchstaben, Ziffern und Unterstrich.",
        ),
    )
    .optional(),
  avatarUrl: avatarUrlSchema.nullable().optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z
    .string()
    .min(10, "Das Passwort muss mindestens 10 Zeichen lang sein.")
    .max(256, "Das Passwort darf höchstens 256 Zeichen lang sein."),
});

const visibilitySchema = z.enum(Visibility);

/** PATCH /me/privacy: alle Felder optional, nur Enumwerte, unbekannte Felder sind ein Fehler. */
export const updatePrivacySchema = z.strictObject({
  profileVisibility: visibilitySchema.optional(),
  watchlistVisibility: visibilitySchema.optional(),
  statsVisibility: visibilitySchema.optional(),
});

/** Sichtbarkeitseinstellungen des Users (Antwort von GET/PATCH /me/privacy). */
const privacySelect = {
  profileVisibility: true,
  watchlistVisibility: true,
  statsVisibility: true,
} as const;

/**
 * Routen unter /me: eigenes Profil, Passwort und Privatsphäre-Einstellungen
 * (alle hinter requireAuth).
 */
export const meRoutes: FastifyPluginAsync<MeRoutesOptions> = async (app, options) => {
  const { prisma } = options;
  const errorResponseBuilder = () => rateLimitedError();

  app.patch("/profile", { preHandler: app.requireAuth }, async (request) => {
    const current = getAuthUser(request);
    const input = updateProfileSchema.parse(request.body ?? {});

    if (input.username !== undefined && input.username !== current.username) {
      const owner = await prisma.user.findUnique({
        where: { username: input.username },
        select: { id: true },
      });
      if (owner && owner.id !== current.id) {
        throw usernameTaken();
      }
    }

    try {
      const update = prisma.user.update({
        where: { id: current.id },
        data: {
          displayName: input.displayName,
          username: input.username,
          avatarUrl: input.avatarUrl,
        },
        select: publicUserSelect,
      });
      // Eine neue Avatar-URL (oder null) ersetzt ein hochgeladenes Profilbild.
      const [user] =
        input.avatarUrl === undefined
          ? [await update]
          : await prisma.$transaction([
              update,
              prisma.userAvatar.deleteMany({ where: { userId: current.id } }),
            ]);
      return { user };
    } catch (error) {
      // Gleichzeitige Änderung: Unique-Constraint greift erst beim Update.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw usernameTaken();
      }
      throw error;
    }
  });

  app.post(
    "/password",
    {
      // Schutz gegen Durchprobieren des aktuellen Passworts mit gestohlener Session.
      config: { rateLimit: { max: 10, timeWindow: FIFTEEN_MINUTES, errorResponseBuilder } },
      preHandler: app.requireAuth,
    },
    async (request, reply) => {
      const current = getAuthUser(request);
      const input = changePasswordSchema.parse(request.body);

      const stored = await prisma.user.findUnique({
        where: { id: current.id },
        select: { passwordHash: true },
      });
      if (!(await verifyPassword(stored?.passwordHash, input.currentPassword))) {
        throw new ApiError(401, "INVALID_CREDENTIALS", "Das aktuelle Passwort ist falsch.");
      }

      // requireAuth hat das Cookie bereits geprüft; die aktuelle Session bleibt bestehen.
      const currentToken = request.cookies[SESSION_COOKIE_NAME] ?? "";
      const passwordHash = await hashPassword(input.newPassword);
      await prisma.$transaction([
        prisma.user.update({ where: { id: current.id }, data: { passwordHash } }),
        prisma.session.deleteMany({
          where: { userId: current.id, NOT: { tokenHash: hashToken(currentToken) } },
        }),
      ]);

      return reply.status(204).send();
    },
  );

  app.get("/privacy", { preHandler: app.requireAuth }, async (request) => {
    const current = getAuthUser(request);
    const privacy = await prisma.user.findUniqueOrThrow({
      where: { id: current.id },
      select: privacySelect,
    });
    return { privacy };
  });

  app.patch("/privacy", { preHandler: app.requireAuth }, async (request) => {
    const current = getAuthUser(request);
    const input = updatePrivacySchema.parse(request.body ?? {});
    const privacy = await prisma.user.update({
      where: { id: current.id },
      data: input,
      select: privacySelect,
    });
    return { privacy };
  });
};
