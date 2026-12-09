import { type PrismaClient, Prisma } from "@myseries/db";
import type { FastifyPluginAsync, FastifyRequest, preHandlerAsyncHookHandler } from "fastify";
import { z } from "zod";
import { ApiError, rateLimitedError } from "../http/errors.js";
import { defaultWatchlistData } from "../watchlists/service.js";
import { passwordResetRoutes } from "./password-reset.js";
import { getAuthUser } from "./plugin.js";
import { hashPassword, verifyPassword } from "./password.js";
import { clearSessionCookie, publicUserSelect, setSessionCookie } from "./session.js";

export interface AuthRoutesOptions {
  prisma: PrismaClient;
  cookieSecure: boolean;
  /** Basis-URL des Frontends (Links in Mails). */
  webUrl: string;
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

const normalizedString = () => z.string().trim().toLowerCase();

export const registerSchema = z.object({
  email: normalizedString().pipe(
    z.email({ error: "Ungültige E-Mail-Adresse." }).max(254, "E-Mail-Adresse ist zu lang."),
  ),
  username: normalizedString().pipe(
    z
      .string()
      .regex(
        /^[a-z0-9_]{3,30}$/,
        "Benutzername: 3–30 Zeichen, nur Buchstaben, Ziffern und Unterstrich.",
      ),
  ),
  password: z
    .string()
    .min(10, "Das Passwort muss mindestens 10 Zeichen lang sein.")
    .max(256, "Das Passwort darf höchstens 256 Zeichen lang sein."),
  displayName: z.string().trim().min(1).max(50).optional(),
});

export const loginSchema = z.object({
  email: normalizedString().min(1).max(254),
  password: z.string().min(1).max(256),
});

function invalidCredentials(): ApiError {
  return new ApiError(401, "INVALID_CREDENTIALS", "E-Mail oder Passwort ist falsch.");
}

function emailKey(request: FastifyRequest): string | undefined {
  const body = request.body as { email?: unknown } | undefined;
  return typeof body?.email === "string" ? body.email.trim().toLowerCase() : undefined;
}

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (app, options) => {
  const { prisma, cookieSecure } = options;
  const errorResponseBuilder = () => rateLimitedError();

  // Zusätzlich zum IP-Limit: höchstens 5 Login-Versuche pro E-Mail in 15 Minuten.
  const loginByEmail = app.createRateLimit({
    max: 5,
    timeWindow: FIFTEEN_MINUTES,
    keyGenerator: (request) => `login-email:${emailKey(request) ?? ""}`,
  });
  const limitLoginByEmail: preHandlerAsyncHookHandler = async (request, reply) => {
    if (emailKey(request) === undefined) {
      return;
    }
    const result = await loginByEmail(request);
    if (!result.isAllowed && result.isExceeded) {
      reply.header("retry-after", result.ttlInSeconds);
      throw rateLimitedError();
    }
  };

  app.post(
    "/register",
    { config: { rateLimit: { max: 5, timeWindow: ONE_HOUR, errorResponseBuilder } } },
    async (request, reply) => {
      const input = registerSchema.parse(request.body);

      const [emailOwner, usernameOwner] = await Promise.all([
        prisma.user.findUnique({ where: { email: input.email }, select: { id: true } }),
        prisma.user.findUnique({ where: { username: input.username }, select: { id: true } }),
      ]);
      if (emailOwner) {
        throw new ApiError(409, "EMAIL_TAKEN", "Diese E-Mail-Adresse ist bereits registriert.");
      }
      if (usernameOwner) {
        throw new ApiError(409, "USERNAME_TAKEN", "Dieser Benutzername ist bereits vergeben.");
      }

      const passwordHash = await hashPassword(input.password);
      let user;
      try {
        user = await prisma.user.create({
          data: {
            email: input.email,
            username: input.username,
            displayName: input.displayName ?? input.username,
            passwordHash,
            // Standardliste in derselben Transaktion (Nested Write) anlegen.
            watchlists: { create: defaultWatchlistData() },
          },
          select: publicUserSelect,
        });
      } catch (error) {
        // Gleichzeitige Registrierung: Unique-Constraint greift erst beim Insert.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          const target = JSON.stringify(error.meta?.target ?? "");
          throw target.includes("username")
            ? new ApiError(409, "USERNAME_TAKEN", "Dieser Benutzername ist bereits vergeben.")
            : new ApiError(409, "EMAIL_TAKEN", "Diese E-Mail-Adresse ist bereits registriert.");
        }
        throw error;
      }

      setSessionCookie(reply, await app.sessions.create(user.id), cookieSecure);
      return reply.status(201).send({ user });
    },
  );

  app.post(
    "/login",
    {
      config: { rateLimit: { max: 10, timeWindow: FIFTEEN_MINUTES, errorResponseBuilder } },
      preHandler: limitLoginByEmail,
    },
    async (request, reply) => {
      const input = loginSchema.parse(request.body);

      const user = await prisma.user.findUnique({
        where: { email: input.email },
        select: { ...publicUserSelect, passwordHash: true },
      });
      // Bei unbekannter E-Mail wird gegen einen Dummy-Hash geprüft: gleiche Dauer, gleiche 401.
      const valid = await verifyPassword(user?.passwordHash, input.password);
      if (!user || !valid) {
        throw invalidCredentials();
      }

      const { passwordHash: _passwordHash, ...publicUser } = user;
      setSessionCookie(reply, await app.sessions.create(user.id), cookieSecure);
      return reply.status(200).send({ user: publicUser });
    },
  );

  app.post("/logout", async (request, reply) => {
    const token = request.cookies["myseries_session"];
    if (token) {
      await app.sessions.revoke(token);
    }
    clearSessionCookie(reply, cookieSecure);
    return reply.status(204).send();
  });

  app.get("/me", { preHandler: app.requireAuth }, async (request) => {
    return { user: getAuthUser(request) };
  });

  await app.register(passwordResetRoutes, {
    prefix: "/password-reset",
    prisma,
    webUrl: options.webUrl,
  });
};
