import { type PrismaClient, TitleType } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { parseTitleId } from "../catalog/ids.js";
import { ApiError } from "../http/errors.js";
import { getFavoriteCandidates, getFavoriteSeries } from "./service.js";

export interface FavoriteRoutesOptions {
  prisma: PrismaClient;
}

export const setFavoriteSchema = z.strictObject({ titleId: z.string().max(32) });

/**
 * Lieblingsserie: GET/PUT/DELETE /me/favorite-series (alle hinter requireAuth). Wählbar ist jede
 * Serie aus den eigenen Watchlists; fremde Profile zeigen sie, sobald das Profil sichtbar ist.
 */
export const favoriteRoutes: FastifyPluginAsync<FavoriteRoutesOptions> = async (app, options) => {
  const { prisma } = options;

  app.addHook("preHandler", app.requireAuth);

  app.get("/me/favorite-series", async (request) => {
    const user = getAuthUser(request);
    const [favorite, candidates] = await Promise.all([
      getFavoriteSeries(prisma, user.id, true),
      getFavoriteCandidates(prisma, user.id),
    ]);
    // Die aktuelle Auswahl bleibt wählbar, auch wenn sie in keiner Liste mehr steht.
    if (favorite && !candidates.some((entry) => entry.id === favorite.id)) {
      const { id, name, posterPath, score } = favorite;
      candidates.unshift({ id, name, posterPath, score });
    }
    return { favorite, candidates };
  });

  app.put("/me/favorite-series", async (request) => {
    const user = getAuthUser(request);
    const { titleId } = setFavoriteSchema.parse(request.body ?? {});
    const parsed = parseTitleId(titleId);
    if (!parsed || parsed.type !== "tv") {
      throw new ApiError(400, "NOT_A_SERIES", "Nur Serien können Lieblingsserie sein.");
    }
    const title = await prisma.title.findFirst({
      where: {
        type: TitleType.TV,
        tmdbId: parsed.tmdbId,
        watchlistItems: { some: { watchlist: { userId: user.id } } },
      },
      select: { id: true, tmdbId: true },
    });
    if (!title) {
      throw new ApiError(404, "NOT_FOUND", "Die Serie steht in keiner deiner Watchlists.");
    }
    await prisma.user.update({ where: { id: user.id }, data: { favoriteTitleId: title.id } });
    return { favorite: await getFavoriteSeries(prisma, user.id, true) };
  });

  app.delete("/me/favorite-series", async (request, reply) => {
    const user = getAuthUser(request);
    await prisma.user.update({ where: { id: user.id }, data: { favoriteTitleId: null } });
    return reply.status(204).send();
  });
};
