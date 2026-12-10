import { type PrismaClient, Prisma, TitleType } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { parseTitleId, type ParsedTitleId } from "../catalog/ids.js";
import { ApiError } from "../http/errors.js";
import { getUpNext } from "./up-next.js";

export interface ProgressRoutesOptions {
  prisma: PrismaClient;
}

/** Höchste zulässige Staffelnummer (TMDB-Staffeln sind kleine Ganzzahlen, 0 = Specials). */
export const MAX_SEASON_NUMBER = 9999;

const titleIdSchema = z.string().transform((value, ctx): ParsedTitleId => {
  const parsed = parseTitleId(value);
  if (!parsed) {
    ctx.addIssue({ code: "custom", message: "Ungültige Titel-ID (Format movie-123 oder tv-123)." });
    return z.NEVER;
  }
  return parsed;
});

const episodeIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, "Ungültige Episoden-ID.");

const seasonNumberSchema = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,3})$/, "Ungültige Staffelnummer (Ganzzahl ab 0).")
  .transform(Number)
  .pipe(z.number().int().min(0).max(MAX_SEASON_NUMBER));

export const titleParamsSchema = z.object({ titleId: titleIdSchema });
export const episodeParamsSchema = z.object({ episodeId: episodeIdSchema });
export const seasonParamsSchema = z.object({
  titleId: titleIdSchema,
  seasonNumber: seasonNumberSchema,
});

function notFound(message: string): ApiError {
  return new ApiError(404, "NOT_FOUND", message);
}

function toTitleType(type: ParsedTitleId["type"]): TitleType {
  return type === "movie" ? TitleType.MOVIE : TitleType.TV;
}

function titleWhere(title: ParsedTitleId) {
  return { type: toTitleType(title.type), tmdbId: title.tmdbId };
}

/** Fremdschlüsselverletzung: Episode wurde zwischen Prüfung und Schreiben gelöscht. */
function isForeignKeyViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003";
}

/**
 * Episodenfortschritt des angemeldeten Users (alle Routen hinter requireAuth). Jede Abfrage
 * filtert auf den angemeldeten User; Schreiboperationen sind idempotent und liefern 204.
 */
export const progressRoutes: FastifyPluginAsync<ProgressRoutesOptions> = async (app, options) => {
  const { prisma } = options;

  app.addHook("preHandler", app.requireAuth);

  async function requireEpisode(episodeId: string): Promise<void> {
    const episode = await prisma.episode.findUnique({
      where: { id: episodeId },
      select: { id: true },
    });
    if (!episode) {
      throw notFound("Episode nicht gefunden.");
    }
  }

  /** Staffel einer Serie inkl. Episoden-IDs in einer Abfrage; Filme → 400, unbekannt → 404. */
  async function findSeason(title: ParsedTitleId, seasonNumber: number) {
    if (title.type !== "tv") {
      throw new ApiError(400, "NOT_A_SERIES", "Staffeln gibt es nur bei Serien.");
    }
    const season = await prisma.season.findFirst({
      where: { seasonNumber, title: titleWhere(title) },
      select: { id: true, episodes: { select: { id: true } } },
    });
    if (!season) {
      throw notFound("Staffel nicht gefunden.");
    }
    return season;
  }

  // «Weiterschauen»: nächste Episoden der Serien, die der User gerade schaut (siehe up-next.ts).
  app.get("/up-next", async (request) => {
    const user = getAuthUser(request);
    return { items: await getUpNext(prisma, user.id) };
  });

  app.get("/titles/:titleId", async (request) => {
    const user = getAuthUser(request);
    const { titleId } = titleParamsSchema.parse(request.params);
    const title = await prisma.title.findUnique({
      where: { type_tmdbId: titleWhere(titleId) },
      select: { id: true },
    });
    if (!title) {
      throw notFound("Titel nicht gefunden.");
    }
    const rows = await prisma.episodeProgress.findMany({
      where: { userId: user.id, episode: { season: { titleId: title.id } } },
      select: { episodeId: true },
      orderBy: [
        { episode: { season: { seasonNumber: "asc" } } },
        { episode: { episodeNumber: "asc" } },
      ],
    });
    return { watchedEpisodeIds: rows.map((row) => row.episodeId) };
  });

  app.put("/episodes/:episodeId", async (request, reply) => {
    const user = getAuthUser(request);
    const { episodeId } = episodeParamsSchema.parse(request.params);
    await requireEpisode(episodeId);
    try {
      // skipDuplicates statt create: doppeltes (auch paralleles) PUT bleibt idempotent.
      await prisma.episodeProgress.createMany({
        data: [{ userId: user.id, episodeId }],
        skipDuplicates: true,
      });
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw notFound("Episode nicht gefunden.");
      }
      throw error;
    }
    return reply.status(204).send();
  });

  app.delete("/episodes/:episodeId", async (request, reply) => {
    const user = getAuthUser(request);
    const { episodeId } = episodeParamsSchema.parse(request.params);
    await requireEpisode(episodeId);
    await prisma.episodeProgress.deleteMany({ where: { userId: user.id, episodeId } });
    return reply.status(204).send();
  });

  app.put("/titles/:titleId/seasons/:seasonNumber", async (request, reply) => {
    const user = getAuthUser(request);
    const { titleId, seasonNumber } = seasonParamsSchema.parse(request.params);
    const season = await findSeason(titleId, seasonNumber);
    if (season.episodes.length > 0) {
      try {
        await prisma.episodeProgress.createMany({
          data: season.episodes.map((episode) => ({ userId: user.id, episodeId: episode.id })),
          skipDuplicates: true,
        });
      } catch (error) {
        if (isForeignKeyViolation(error)) {
          throw notFound("Staffel nicht gefunden.");
        }
        throw error;
      }
    }
    return reply.status(204).send();
  });

  app.delete("/titles/:titleId/seasons/:seasonNumber", async (request, reply) => {
    const user = getAuthUser(request);
    const { titleId, seasonNumber } = seasonParamsSchema.parse(request.params);
    const season = await findSeason(titleId, seasonNumber);
    await prisma.episodeProgress.deleteMany({
      where: { userId: user.id, episode: { seasonId: season.id } },
    });
    return reply.status(204).send();
  });
};
