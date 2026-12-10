import { type PrismaClient, TitleType } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { parseTitleId } from "../catalog/ids.js";
import { ApiError } from "../http/errors.js";
import {
  getFriendsNowWatching,
  getNowWatching,
  getNowWatchingCandidates,
  getTitleFriends,
} from "./service.js";

export interface NowWatchingRoutesOptions {
  prisma: PrismaClient;
}

const titleFriendsParams = z.object({ id: z.string().max(32) });

export const setNowWatchingSchema = z.strictObject({
  titleId: z.string().max(32),
});

/**
 * «Schaue ich gerade»: GET/PUT/DELETE /me/now-watching (alle hinter requireAuth).
 *
 * Wählbar ist jede Serie aus den eigenen Watchlists; fremde Profile zeigen die Auswahl, wenn die
 * Statistiken für den Betrachter sichtbar sind (siehe users/routes.ts).
 */
export const nowWatchingRoutes: FastifyPluginAsync<NowWatchingRoutesOptions> = async (
  app,
  options,
) => {
  const { prisma } = options;

  app.addHook("preHandler", app.requireAuth);

  app.get("/me/now-watching", async (request) => {
    const user = getAuthUser(request);
    const [nowWatching, candidates] = await Promise.all([
      getNowWatching(prisma, user.id),
      getNowWatchingCandidates(prisma, user.id),
    ]);
    // Die aktuelle Auswahl bleibt wählbar, auch wenn sie sonst nicht mehr angeboten würde.
    if (nowWatching && !candidates.some((entry) => entry.id === nowWatching.title.id)) {
      const { id, name, posterPath } = nowWatching.title;
      candidates.unshift({ id, name, posterPath });
    }
    return { nowWatching, candidates };
  });

  // «Freunde schauen gerade»: gewählte Serien der Freunde (nur mit Stats-Freigabe).
  app.get("/friends/now-watching", async (request) => {
    const user = getAuthUser(request);
    return { friends: await getFriendsNowWatching(prisma, user.id) };
  });

  // «Freunde schauen das auch»: Freunde mit diesem Titel in einer Watchlist.
  app.get("/titles/:id/friends", async (request) => {
    const user = getAuthUser(request);
    const { id } = titleFriendsParams.parse(request.params);
    const parsed = parseTitleId(id);
    if (!parsed) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Ungültige Titel-ID (Format movie-123 oder tv-123).",
      );
    }
    const title = await prisma.title.findUnique({
      where: {
        type_tmdbId: {
          type: parsed.type === "tv" ? TitleType.TV : TitleType.MOVIE,
          tmdbId: parsed.tmdbId,
        },
      },
      select: { id: true },
    });
    return { friends: title ? await getTitleFriends(prisma, user.id, title.id) : [] };
  });

  app.put("/me/now-watching", async (request) => {
    const user = getAuthUser(request);
    const { titleId } = setNowWatchingSchema.parse(request.body ?? {});
    const parsed = parseTitleId(titleId);
    if (!parsed || parsed.type !== "tv") {
      throw new ApiError(400, "NOT_A_SERIES", "Nur Serien können als «Schaue ich gerade» gelten.");
    }
    const title = await prisma.title.findFirst({
      where: {
        type: TitleType.TV,
        tmdbId: parsed.tmdbId,
        watchlistItems: { some: { watchlist: { userId: user.id } } },
      },
      select: { id: true },
    });
    if (!title) {
      throw new ApiError(404, "NOT_FOUND", "Die Serie steht in keiner deiner Watchlists.");
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { nowWatchingTitleId: title.id, nowWatchingSince: new Date() },
    });
    return { nowWatching: await getNowWatching(prisma, user.id) };
  });

  app.delete("/me/now-watching", async (request, reply) => {
    const user = getAuthUser(request);
    await prisma.user.update({
      where: { id: user.id },
      data: { nowWatchingTitleId: null, nowWatchingSince: null },
    });
    return reply.status(204).send();
  });
};
