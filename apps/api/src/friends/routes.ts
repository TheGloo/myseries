import { FriendshipStatus, Prisma, type PrismaClient, Visibility } from "@myseries/db";
import type { FastifyPluginAsync, FastifyRequest, preHandlerAsyncHookHandler } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { clientIpKey } from "../http/client-ip.js";
import { ApiError, rateLimitedError } from "../http/errors.js";
import { getFriendsActivity } from "./activity.js";
import { friendshipPair } from "./visibility.js";

export interface FriendsRoutesOptions {
  prisma: PrismaClient;
}

const ONE_MINUTE = 60 * 1000;
const ONE_HOUR = 60 * ONE_MINUTE;
const THIRTY_DAYS = 30 * 24 * ONE_HOUR;

/** Höchstens so viele offene (PENDING) ausgehende Anfragen pro User. */
export const MAX_PENDING_OUTGOING = 50;
/** Wartezeit, bis der ursprüngliche Absender nach einer Ablehnung erneut anfragen darf. */
export const DECLINE_COOLDOWN_MS = THIRTY_DAYS;
/** Höchstzahl der Treffer der User-Suche. */
export const SEARCH_LIMIT = 20;

/** Öffentliche Felder eines anderen Users (nie E-Mail). */
const friendUserSelect = {
  id: true,
  username: true,
  displayName: true,
  avatarUrl: true,
} as const;

type FriendUser = Prisma.UserGetPayload<{ select: typeof friendUserSelect }>;

export type Relation = "none" | "friends" | "outgoing" | "incoming";

const usernameInput = z.string().trim().toLowerCase().min(1).max(64);

export const createRequestSchema = z.object({ username: usernameInput });

export const searchQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(2, "Der Suchbegriff muss mindestens 2 Zeichen lang sein.")
    .max(32, "Der Suchbegriff darf höchstens 32 Zeichen lang sein.")
    .toLowerCase(),
});

const idParamsSchema = z.object({ id: z.string().min(1).max(64) });
const userIdParamsSchema = z.object({ userId: z.string().min(1).max(64) });

function requestNotFound(): ApiError {
  return new ApiError(404, "REQUEST_NOT_FOUND", "Freundschaftsanfrage nicht gefunden.");
}

function requestExists(): ApiError {
  return new ApiError(
    409,
    "REQUEST_EXISTS",
    "Es besteht bereits eine Freundschaft oder offene Anfrage mit diesem User.",
  );
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

const friendshipInclude = {
  requester: { select: friendUserSelect },
  addressee: { select: friendUserSelect },
} as const;

type FriendshipWithUsers = Prisma.FriendshipGetPayload<{ include: typeof friendshipInclude }>;

/** Anfrage aus Sicht von `viewerId`: `user` ist immer die andere Seite. */
function toRequestDto(friendship: FriendshipWithUsers, viewerId: string) {
  return {
    id: friendship.id,
    status: friendship.status,
    user: friendship.requesterId === viewerId ? friendship.addressee : friendship.requester,
    createdAt: friendship.createdAt,
  };
}

export const friendsRoutes: FastifyPluginAsync<FriendsRoutesOptions> = async (app, options) => {
  const { prisma } = options;

  /** Rate-Limit pro angemeldetem User; muss nach `requireAuth` laufen. */
  function limitPerUser(name: string, max: number, timeWindow: number): preHandlerAsyncHookHandler {
    const limiter = app.createRateLimit({
      max,
      timeWindow,
      keyGenerator: (request: FastifyRequest) =>
        `${name}:${request.user?.id ?? clientIpKey(request)}`,
    });
    return async (request, reply) => {
      const result = await limiter(request);
      if (!result.isAllowed && result.isExceeded) {
        reply.header("retry-after", result.ttlInSeconds);
        throw rateLimitedError();
      }
    };
  }

  const requestLimit = limitPerUser("friend-requests", 20, ONE_HOUR);
  const searchLimit = limitPerUser("user-search", 30, ONE_MINUTE);

  async function assertPendingQuota(userId: string): Promise<void> {
    const pending = await prisma.friendship.count({
      where: { requesterId: userId, status: FriendshipStatus.PENDING },
    });
    if (pending >= MAX_PENDING_OUTGOING) {
      throw new ApiError(
        429,
        "TOO_MANY_PENDING_REQUESTS",
        `Du hast bereits ${MAX_PENDING_OUTGOING} offene Freundschaftsanfragen.`,
      );
    }
  }

  app.post(
    "/friends/requests",
    { preHandler: [app.requireAuth, requestLimit] },
    async (request, reply) => {
      const me = getAuthUser(request);
      const input = createRequestSchema.parse(request.body);

      const target = await prisma.user.findUnique({
        where: { username: input.username },
        select: { id: true },
      });
      if (!target) {
        throw new ApiError(404, "USER_NOT_FOUND", "User nicht gefunden.");
      }
      if (target.id === me.id) {
        throw new ApiError(
          400,
          "CANNOT_REQUEST_SELF",
          "Du kannst dir nicht selbst eine Anfrage senden.",
        );
      }

      const pair = friendshipPair(me.id, target.id);
      const existing = await prisma.friendship.findUnique({
        where: { userLowId_userHighId: pair },
      });

      if (!existing) {
        await assertPendingQuota(me.id);
        try {
          const created = await prisma.friendship.create({
            data: { requesterId: me.id, addresseeId: target.id, ...pair },
            include: friendshipInclude,
          });
          return reply.status(201).send({ request: toRequestDto(created, me.id) });
        } catch (error) {
          // Gleichzeitige Anfrage (auch in Gegenrichtung): der Unique-Index greift beim Insert.
          if (isUniqueViolation(error)) {
            throw requestExists();
          }
          throw error;
        }
      }

      if (existing.status === FriendshipStatus.ACCEPTED) {
        throw requestExists();
      }

      if (existing.status === FriendshipStatus.PENDING) {
        if (existing.requesterId === me.id) {
          throw requestExists();
        }
        // Offene Gegenanfrage: wird angenommen.
        const accepted = await prisma.friendship.updateMany({
          where: { id: existing.id, addresseeId: me.id, status: FriendshipStatus.PENDING },
          data: { status: FriendshipStatus.ACCEPTED, respondedAt: new Date() },
        });
        if (accepted.count === 0) {
          throw requestExists();
        }
        const friendship = await prisma.friendship.findUniqueOrThrow({
          where: { id: existing.id },
          include: friendshipInclude,
        });
        return reply.status(200).send({ request: toRequestDto(friendship, me.id) });
      }

      // DECLINED: Der Ablehnende darf jederzeit anfragen, der ursprüngliche Absender erst nach
      // Ablauf der Wartefrist.
      if (existing.requesterId === me.id) {
        const declinedAt = (existing.respondedAt ?? existing.createdAt).getTime();
        if (Date.now() - declinedAt < DECLINE_COOLDOWN_MS) {
          throw requestExists();
        }
      }
      await assertPendingQuota(me.id);
      const reopened = await prisma.friendship.updateMany({
        where: { id: existing.id, status: FriendshipStatus.DECLINED },
        data: {
          requesterId: me.id,
          addresseeId: target.id,
          status: FriendshipStatus.PENDING,
          createdAt: new Date(),
          respondedAt: null,
        },
      });
      if (reopened.count === 0) {
        throw requestExists();
      }
      const friendship = await prisma.friendship.findUniqueOrThrow({
        where: { id: existing.id },
        include: friendshipInclude,
      });
      return reply.status(201).send({ request: toRequestDto(friendship, me.id) });
    },
  );

  app.get("/friends/requests", { preHandler: app.requireAuth }, async (request) => {
    const me = getAuthUser(request);
    const pending = await prisma.friendship.findMany({
      where: {
        status: FriendshipStatus.PENDING,
        OR: [{ requesterId: me.id }, { addresseeId: me.id }],
      },
      include: friendshipInclude,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    });
    const toDto = (friendship: FriendshipWithUsers) => {
      const { id, user, createdAt } = toRequestDto(friendship, me.id);
      return { id, user, createdAt };
    };
    return {
      incoming: pending.filter((f) => f.addresseeId === me.id).map(toDto),
      outgoing: pending.filter((f) => f.requesterId === me.id).map(toDto),
    };
  });

  /** Beantwortet eine an `me` gerichtete PENDING-Anfrage; sonst 404. */
  async function respond(
    requestId: string,
    meId: string,
    status: typeof FriendshipStatus.ACCEPTED | typeof FriendshipStatus.DECLINED,
  ) {
    const result = await prisma.friendship.updateMany({
      where: { id: requestId, addresseeId: meId, status: FriendshipStatus.PENDING },
      data: { status, respondedAt: new Date() },
    });
    if (result.count === 0) {
      throw requestNotFound();
    }
    const friendship = await prisma.friendship.findUniqueOrThrow({
      where: { id: requestId },
      include: friendshipInclude,
    });
    return { request: toRequestDto(friendship, meId) };
  }

  app.post("/friends/requests/:id/accept", { preHandler: app.requireAuth }, async (request) => {
    const me = getAuthUser(request);
    const { id } = idParamsSchema.parse(request.params);
    return respond(id, me.id, FriendshipStatus.ACCEPTED);
  });

  app.post("/friends/requests/:id/decline", { preHandler: app.requireAuth }, async (request) => {
    const me = getAuthUser(request);
    const { id } = idParamsSchema.parse(request.params);
    return respond(id, me.id, FriendshipStatus.DECLINED);
  });

  app.delete("/friends/requests/:id", { preHandler: app.requireAuth }, async (request, reply) => {
    const me = getAuthUser(request);
    const { id } = idParamsSchema.parse(request.params);
    const result = await prisma.friendship.deleteMany({
      where: { id, requesterId: me.id, status: FriendshipStatus.PENDING },
    });
    if (result.count === 0) {
      throw requestNotFound();
    }
    return reply.status(204).send();
  });

  app.get("/friends", { preHandler: app.requireAuth }, async (request) => {
    const me = getAuthUser(request);
    const friendships = await prisma.friendship.findMany({
      where: {
        status: FriendshipStatus.ACCEPTED,
        OR: [{ requesterId: me.id }, { addresseeId: me.id }],
      },
      include: friendshipInclude,
    });
    const friends = friendships
      .map((friendship) => {
        const other =
          friendship.requesterId === me.id ? friendship.addressee : friendship.requester;
        return { ...other, since: friendship.respondedAt ?? friendship.createdAt };
      })
      .sort((a, b) => a.username.localeCompare(b.username));
    return { friends };
  });

  // «Aktivitäten»: was Freunde zuletzt geschaut und bewertet haben (siehe activity.ts).
  app.get("/friends/activity", { preHandler: app.requireAuth }, async (request) => {
    const me = getAuthUser(request);
    return { items: await getFriendsActivity(prisma, me.id) };
  });

  app.delete("/friends/:userId", { preHandler: app.requireAuth }, async (request, reply) => {
    const me = getAuthUser(request);
    const { userId } = userIdParamsSchema.parse(request.params);
    const result =
      userId === me.id
        ? { count: 0 }
        : await prisma.friendship.deleteMany({
            where: { ...friendshipPair(me.id, userId), status: FriendshipStatus.ACCEPTED },
          });
    if (result.count === 0) {
      throw new ApiError(404, "FRIEND_NOT_FOUND", "Freundschaft nicht gefunden.");
    }
    return reply.status(204).send();
  });

  app.get("/users/search", { preHandler: [app.requireAuth, searchLimit] }, async (request) => {
    const me = getAuthUser(request);
    const { q } = searchQuerySchema.parse(request.query);

    // Grosszügig laden und exakt nachfiltern: `_` ist in Benutzernamen erlaubt, aber ein
    // LIKE-Platzhalter. Exakte Treffer stehen vorne.
    const candidates: FriendUser[] = await prisma.user.findMany({
      where: {
        id: { not: me.id },
        username: { startsWith: q, mode: "insensitive" },
        OR: [{ profileVisibility: { not: Visibility.NOBODY } }, { username: q }],
      },
      select: friendUserSelect,
      orderBy: { username: "asc" },
      take: SEARCH_LIMIT * 3,
    });
    const users = candidates
      .filter((user) => user.username.toLowerCase().startsWith(q))
      .sort((a, b) => Number(b.username === q) - Number(a.username === q))
      .slice(0, SEARCH_LIMIT);

    const friendships =
      users.length === 0
        ? []
        : await prisma.friendship.findMany({
            where: {
              status: { in: [FriendshipStatus.PENDING, FriendshipStatus.ACCEPTED] },
              OR: [
                { requesterId: me.id, addresseeId: { in: users.map((u) => u.id) } },
                { addresseeId: me.id, requesterId: { in: users.map((u) => u.id) } },
              ],
            },
            select: { requesterId: true, addresseeId: true, status: true },
          });
    const relationOf = (userId: string): Relation => {
      const friendship = friendships.find(
        (f) => f.requesterId === userId || f.addresseeId === userId,
      );
      if (!friendship) {
        return "none";
      }
      if (friendship.status === FriendshipStatus.ACCEPTED) {
        return "friends";
      }
      return friendship.requesterId === me.id ? "outgoing" : "incoming";
    };

    return {
      users: users.map((user) => ({
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
        relation: relationOf(user.id),
      })),
    };
  });
};
