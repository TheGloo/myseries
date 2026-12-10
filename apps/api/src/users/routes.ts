import { FriendshipStatus, type PrismaClient } from "@myseries/db";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import { z } from "zod";
import { getViewerId } from "../auth/plugin.js";
import type { Relation } from "../friends/routes.js";
import { canView, friendshipPair } from "../friends/visibility.js";
import { clientIpKey } from "../http/client-ip.js";
import { rateLimitedError } from "../http/errors.js";
import { listQuerySchema } from "../watchlists/routes.js";
import {
  previewPostersOf,
  toItemDtosWithScore,
  toWatchlistSummaryDto,
  watchlistItemOrder,
  watchlistItemSelect,
  watchlistSummaryInclude,
} from "../watchlists/service.js";
import { getFavoriteSeries } from "../favorite/index.js";
import { getNowWatching } from "../now-watching/index.js";
import { getUserRatings } from "../ratings/index.js";
import { computeUserStats } from "./stats.service.js";
import { getUserActivity } from "./activity.js";
import { resolveVisibleUser, userNotFound } from "./visible-user.js";

export interface UsersRoutesOptions {
  prisma: PrismaClient;
}

/** Rate-Limit der lesenden Profil-Routen: Requests pro Minute und User-ID bzw. IP. */
export const USERS_READ_LIMIT_PER_MINUTE = 60;

const usernameParams = z.object({ username: z.string() });
const watchlistParams = z.object({ username: z.string(), id: z.string().min(1).max(64) });

/** Beziehung des Betrachters zum Ziel-User (Freundschaft bzw. offene Anfrage). */
async function relationBetween(
  prisma: PrismaClient,
  viewerId: string | null,
  userId: string,
): Promise<Relation> {
  if (viewerId === null || viewerId === userId) {
    return "none";
  }
  const friendship = await prisma.friendship.findUnique({
    where: { userLowId_userHighId: friendshipPair(viewerId, userId) },
    select: { requesterId: true, status: true },
  });
  if (!friendship) {
    return "none";
  }
  if (friendship.status === FriendshipStatus.ACCEPTED) {
    return "friends";
  }
  if (friendship.status === FriendshipStatus.PENDING) {
    return friendship.requesterId === viewerId ? "outgoing" : "incoming";
  }
  return "none";
}

/**
 * Lesende Routen für fremde Profile und freigegebene Watchlists (optionale Session).
 * Unbekannte User und fehlende Berechtigung liefern einheitlich `404 NOT_FOUND`.
 */
export const usersRoutes: FastifyPluginAsync<UsersRoutesOptions> = async (app, options) => {
  const { prisma } = options;

  const limiter = app.createRateLimit({
    max: USERS_READ_LIMIT_PER_MINUTE,
    timeWindow: 60 * 1000,
    keyGenerator: (request: FastifyRequest) =>
      `users-read:${request.user?.id ?? clientIpKey(request)}`,
  });

  app.addHook("preHandler", app.optionalAuth);
  app.addHook("preHandler", async (request, reply) => {
    const result = await limiter(request);
    if (!result.isAllowed && result.isExceeded) {
      reply.header("retry-after", result.ttlInSeconds);
      throw rateLimitedError();
    }
  });

  app.get("/users/:username/profile", async (request) => {
    const viewerId = getViewerId(request);
    const { username } = usernameParams.parse(request.params);
    const user = await resolveVisibleUser(prisma, username, viewerId, "profile");
    const [relation, stats, watchlists] = await Promise.all([
      relationBetween(prisma, viewerId, user.id),
      canView(prisma, viewerId, user.id, "stats"),
      canView(prisma, viewerId, user.id, "watchlists"),
    ]);
    // «Schaue ich gerade» verrät Sehgewohnheiten und folgt deshalb der Stats-Freigabe.
    // Die Lieblingsserie gehört zum Profil selbst; die eigene Bewertung dazu nur mit
    // Watchlist-Freigabe (wie die Bewertungen).
    const [nowWatching, favoriteSeries] = await Promise.all([
      stats ? getNowWatching(prisma, user.id) : null,
      getFavoriteSeries(prisma, user.id, watchlists),
    ]);
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      memberSince: user.createdAt.toISOString(),
      relation,
      isSelf: viewerId === user.id,
      can: { stats, watchlists },
      nowWatching,
      favoriteSeries,
    };
  });

  app.get("/users/:username/watchlists", async (request) => {
    const viewerId = getViewerId(request);
    const { username } = usernameParams.parse(request.params);
    const user = await resolveVisibleUser(prisma, username, viewerId, "watchlists");
    const lists = await prisma.watchlist.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        name: true,
        isDefault: true,
        _count: watchlistSummaryInclude._count,
        items: watchlistSummaryInclude.items,
      },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    });
    return lists.map((list) => ({
      id: list.id,
      name: list.name,
      isDefault: list.isDefault,
      itemCount: list._count.items,
      previewPosters: previewPostersOf(list),
    }));
  });

  app.get("/users/:username/stats", async (request) => {
    const viewerId = getViewerId(request);
    const { username } = usernameParams.parse(request.params);
    const user = await resolveVisibleUser(prisma, username, viewerId, "stats");
    return computeUserStats(prisma, user.id);
  });

  // Bewertungen folgen der Watchlist-Freigabe (sie verraten, was jemand gesehen hat).
  app.get("/users/:username/ratings", async (request) => {
    const viewerId = getViewerId(request);
    const { username } = usernameParams.parse(request.params);
    const user = await resolveVisibleUser(prisma, username, viewerId, "watchlists");
    return getUserRatings(prisma, user.id);
  });

  // «Zuletzt geschaut»: Episoden folgen der Stats-, «Gesehen» und Bewertungen der
  // Watchlist-Freigabe (siehe activity.ts).
  app.get("/users/:username/activity", async (request) => {
    const viewerId = getViewerId(request);
    const { username } = usernameParams.parse(request.params);
    const user = await resolveVisibleUser(prisma, username, viewerId, "profile");
    const [episodes, lists] = await Promise.all([
      canView(prisma, viewerId, user.id, "stats"),
      canView(prisma, viewerId, user.id, "watchlists"),
    ]);
    if (!episodes && !lists) {
      throw userNotFound();
    }
    return { items: await getUserActivity(prisma, user.id, { episodes, lists }) };
  });

  app.get("/users/:username/watchlists/:id", async (request) => {
    const viewerId = getViewerId(request);
    const { username, id } = watchlistParams.parse(request.params);
    const { status } = listQuerySchema.parse(request.query);
    const user = await resolveVisibleUser(prisma, username, viewerId, "watchlists");
    const list = await prisma.watchlist.findFirst({
      where: { id, userId: user.id },
      include: watchlistSummaryInclude,
    });
    if (!list) {
      throw userNotFound();
    }
    const items = await prisma.watchlistItem.findMany({
      where: { watchlistId: list.id, status },
      select: watchlistItemSelect,
      orderBy: watchlistItemOrder,
    });
    return {
      watchlist: toWatchlistSummaryDto(list),
      items: await toItemDtosWithScore(prisma, user.id, items),
    };
  });
};
