import { type PrismaClient, TitleType } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { parseTitleId } from "../catalog/ids.js";
import { ApiError } from "../http/errors.js";
import { canRateTitle, RATING_MAX_SCORE, RATING_MIN_SCORE, toRatingDto } from "./service.js";

export interface RatingRoutesOptions {
  prisma: PrismaClient;
}

const titleParams = z.object({ id: z.string().max(32) });

export const setRatingSchema = z.strictObject({
  score: z.number().int().min(RATING_MIN_SCORE).max(RATING_MAX_SCORE),
});

/**
 * Eigene Bewertung eines Titels: GET/PUT/DELETE /titles/:id/rating (alle hinter requireAuth).
 * Bewerten lässt sich, was in einer eigenen Watchlist «Gesehen» oder «Läuft» ist oder gesehene
 * Episoden hat (siehe {@link canRateTitle}). Andere sehen Bewertungen wie die Watchlists.
 */
export const ratingRoutes: FastifyPluginAsync<RatingRoutesOptions> = async (app, options) => {
  const { prisma } = options;

  app.addHook("preHandler", app.requireAuth);

  async function findTitle(rawId: unknown) {
    const { id } = titleParams.parse(rawId);
    const parsed = parseTitleId(id);
    if (!parsed) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Ungültige Titel-ID (Format movie-123 oder tv-123).",
      );
    }
    return prisma.title.findUnique({
      where: {
        type_tmdbId: {
          type: parsed.type === "tv" ? TitleType.TV : TitleType.MOVIE,
          tmdbId: parsed.tmdbId,
        },
      },
      select: { id: true },
    });
  }

  app.get("/titles/:id/rating", async (request) => {
    const user = getAuthUser(request);
    const title = await findTitle(request.params);
    if (!title) {
      return { rating: null, canRate: false };
    }
    const [rating, canRate] = await Promise.all([
      prisma.titleRating.findUnique({
        where: { userId_titleId: { userId: user.id, titleId: title.id } },
        select: { score: true, updatedAt: true },
      }),
      canRateTitle(prisma, user.id, title.id),
    ]);
    // Eine bestehende Bewertung bleibt änderbar, auch wenn der Titel nicht mehr gesehen ist.
    return { rating: rating ? toRatingDto(rating) : null, canRate: canRate || rating !== null };
  });

  app.put("/titles/:id/rating", async (request) => {
    const user = getAuthUser(request);
    const { score } = setRatingSchema.parse(request.body ?? {});
    const title = await findTitle(request.params);
    const key = title ? { userId: user.id, titleId: title.id } : null;
    const existing = key
      ? await prisma.titleRating.findUnique({
          where: { userId_titleId: key },
          select: { score: true },
        })
      : null;
    if (!title || !key || (!existing && !(await canRateTitle(prisma, user.id, title.id)))) {
      throw new ApiError(
        409,
        "NOT_WATCHED",
        "Bewerten kannst du nur, was du gesehen hast oder gerade schaust.",
      );
    }
    const rating = await prisma.titleRating.upsert({
      where: { userId_titleId: key },
      create: { ...key, score },
      update: { score },
      select: { score: true, updatedAt: true },
    });
    return { rating: toRatingDto(rating) };
  });

  app.delete("/titles/:id/rating", async (request, reply) => {
    const user = getAuthUser(request);
    const title = await findTitle(request.params);
    if (title) {
      await prisma.titleRating.deleteMany({ where: { userId: user.id, titleId: title.id } });
    }
    return reply.status(204).send();
  });
};
