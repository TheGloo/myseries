import { type PrismaClient, Prisma, TitleType, WatchStatus } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { parseTitleId, type ParsedTitleId } from "../catalog/ids.js";
import {
  CatalogUpstreamError,
  TitleNotFoundError,
  type CatalogService,
} from "../catalog/service.js";
import { ApiError } from "../http/errors.js";
import { markAllAiredEpisodesWatched } from "../progress/service.js";
import {
  MAX_ITEMS_PER_WATCHLIST,
  MAX_WATCHLISTS_PER_USER,
  WATCHLIST_NAME_MAX_LENGTH,
  ensureDefaultWatchlist,
  lockUserWatchlists,
  toItemDto,
  toItemDtosWithStars,
  toWatchlistDto,
  toWatchlistSummaryDto,
  watchedAtOnCreate,
  watchedAtOnStatusChange,
  watchlistItemOrder,
  watchlistItemSelect,
  watchlistSummaryInclude,
} from "./service.js";

export interface WatchlistRoutesOptions {
  prisma: PrismaClient;
  /**
   * Optional: Katalog, um beim Hinzufügen noch nicht zwischengespeicherte Titel von TMDB zu laden.
   * Ohne Katalog muss der Titel bereits in der DB stehen (sonst 404).
   */
  catalog?: Pick<CatalogService, "getTitle">;
}

const idSchema = z.string().min(1).max(64);

const nameSchema = z
  .string()
  .trim()
  .min(1, "Der Name darf nicht leer sein.")
  .max(
    WATCHLIST_NAME_MAX_LENGTH,
    `Der Name darf höchstens ${WATCHLIST_NAME_MAX_LENGTH} Zeichen lang sein.`,
  );

const statusSchema = z.enum(WatchStatus, {
  error: "Ungültiger Status (erlaubt: PLANNED, WATCHING, WATCHED).",
});

const titleIdSchema = z.string().transform((value, ctx): ParsedTitleId & { raw: string } => {
  const parsed = parseTitleId(value);
  if (!parsed) {
    ctx.addIssue({ code: "custom", message: "Ungültige Titel-ID (Format movie-123 oder tv-123)." });
    return z.NEVER;
  }
  return { ...parsed, raw: value };
});

export const createWatchlistSchema = z.object({ name: nameSchema });
export const updateWatchlistSchema = z.object({ name: nameSchema });
export const listQuerySchema = z.object({ status: statusSchema.optional() });
export const addItemSchema = z.object({
  titleId: titleIdSchema,
  status: statusSchema.optional(),
});
export const updateItemSchema = z
  .object({
    status: statusSchema.optional(),
    /** Ziel-Liste zum Verschieben (muss dem User gehören). */
    watchlistId: idSchema.optional(),
  })
  .refine((value) => value.status !== undefined || value.watchlistId !== undefined, {
    message: "status oder watchlistId angeben.",
  });

/** Neue Schaureihenfolge von «Geplant»: alle geplanten Einträge der Liste, erster zuerst. */
export const reorderPlannedSchema = z.object({
  itemIds: z
    .array(idSchema)
    .max(MAX_ITEMS_PER_WATCHLIST)
    .refine((ids) => new Set(ids).size === ids.length, { message: "Einträge doppelt angegeben." }),
});

const listParams = z.object({ id: idSchema });
const itemParams = z.object({ id: idSchema, itemId: idSchema });
const titleParams = z.object({ id: titleIdSchema });

function notFound(message = "Watchlist nicht gefunden."): ApiError {
  return new ApiError(404, "NOT_FOUND", message);
}

function nameTaken(): ApiError {
  return new ApiError(409, "WATCHLIST_NAME_TAKEN", "Du hast bereits eine Liste mit diesem Namen.");
}

function alreadyInList(): ApiError {
  return new ApiError(409, "ALREADY_IN_WATCHLIST", "Der Titel ist bereits in dieser Liste.");
}

function watchlistFull(): ApiError {
  return new ApiError(
    409,
    "WATCHLIST_FULL",
    `Eine Liste kann höchstens ${MAX_ITEMS_PER_WATCHLIST} Einträge enthalten.`,
  );
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function toTitleType(type: ParsedTitleId["type"]): TitleType {
  return type === "movie" ? TitleType.MOVIE : TitleType.TV;
}

/**
 * Watchlist-Routen (alle hinter requireAuth). Jede Abfrage filtert auf den angemeldeten User;
 * fremde oder nicht vorhandene Listen und Einträge liefern einheitlich 404.
 */
export const watchlistRoutes: FastifyPluginAsync<WatchlistRoutesOptions> = async (app, options) => {
  const { prisma, catalog } = options;

  app.addHook("preHandler", app.requireAuth);

  async function findOwnList(userId: string, id: string) {
    const list = await prisma.watchlist.findFirst({ where: { id, userId } });
    if (!list) {
      throw notFound();
    }
    return list;
  }

  /** Interne Title-ID zur öffentlichen ID; lädt den Titel bei Bedarf über den Katalog. */
  async function resolveTitleId(title: ParsedTitleId & { raw: string }): Promise<string> {
    const where = { type_tmdbId: { type: toTitleType(title.type), tmdbId: title.tmdbId } };
    const cached = await prisma.title.findUnique({ where, select: { id: true } });
    if (cached) {
      return cached.id;
    }
    if (catalog) {
      try {
        await catalog.getTitle(title.raw);
      } catch (error) {
        if (error instanceof TitleNotFoundError) {
          throw notFound("Titel nicht gefunden.");
        }
        if (error instanceof CatalogUpstreamError) {
          throw new ApiError(502, "TMDB_UNAVAILABLE", "TMDB ist nicht erreichbar.");
        }
        throw error;
      }
      const loaded = await prisma.title.findUnique({ where, select: { id: true } });
      if (loaded) {
        return loaded.id;
      }
    }
    throw notFound("Titel nicht gefunden.");
  }

  app.get("/watchlists", async (request) => {
    // Legt die Standardliste für Bestandsuser bei Bedarf an (idempotent).
    const user = getAuthUser(request);
    await ensureDefaultWatchlist(prisma, user.id);
    const lists = await prisma.watchlist.findMany({
      where: { userId: user.id },
      include: watchlistSummaryInclude,
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    });
    return { watchlists: lists.map(toWatchlistSummaryDto) };
  });

  app.post("/watchlists", async (request, reply) => {
    const user = getAuthUser(request);
    const input = createWatchlistSchema.parse(request.body);
    await ensureDefaultWatchlist(prisma, user.id);
    try {
      const list = await prisma.$transaction(async (tx) => {
        await lockUserWatchlists(tx, user.id);
        const count = await tx.watchlist.count({ where: { userId: user.id } });
        if (count >= MAX_WATCHLISTS_PER_USER) {
          throw new ApiError(
            409,
            "WATCHLIST_LIMIT_REACHED",
            `Du kannst höchstens ${MAX_WATCHLISTS_PER_USER} Listen anlegen.`,
          );
        }
        return tx.watchlist.create({ data: { userId: user.id, name: input.name } });
      });
      return reply.status(201).send({ watchlist: toWatchlistDto(list, 0) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw nameTaken();
      }
      throw error;
    }
  });

  app.get("/watchlists/:id", async (request) => {
    const user = getAuthUser(request);
    const { id } = listParams.parse(request.params);
    const { status } = listQuerySchema.parse(request.query);
    const list = await prisma.watchlist.findFirst({
      where: { id, userId: user.id },
      include: watchlistSummaryInclude,
    });
    if (!list) {
      throw notFound();
    }
    const items = await prisma.watchlistItem.findMany({
      where: { watchlistId: list.id, status },
      select: watchlistItemSelect,
      orderBy: watchlistItemOrder,
    });
    return {
      watchlist: toWatchlistSummaryDto(list),
      items: await toItemDtosWithStars(prisma, user.id, items),
    };
  });

  app.patch("/watchlists/:id", async (request) => {
    const user = getAuthUser(request);
    const { id } = listParams.parse(request.params);
    const input = updateWatchlistSchema.parse(request.body);
    await findOwnList(user.id, id);
    try {
      const list = await prisma.watchlist.update({
        where: { id, userId: user.id },
        data: { name: input.name },
        include: watchlistSummaryInclude,
      });
      return { watchlist: toWatchlistSummaryDto(list) };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw nameTaken();
      }
      // Gleichzeitig gelöscht.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw notFound();
      }
      throw error;
    }
  });

  app.delete("/watchlists/:id", async (request, reply) => {
    const user = getAuthUser(request);
    const { id } = listParams.parse(request.params);
    const list = await findOwnList(user.id, id);
    if (list.isDefault) {
      throw new ApiError(409, "DEFAULT_WATCHLIST", "Die Standardliste kann nicht gelöscht werden.");
    }
    await prisma.watchlist.deleteMany({ where: { id, userId: user.id, isDefault: false } });
    return reply.status(204).send();
  });

  app.post("/watchlists/:id/items", async (request, reply) => {
    const user = getAuthUser(request);
    const { id } = listParams.parse(request.params);
    const input = addItemSchema.parse(request.body);
    await findOwnList(user.id, id);
    const titleId = await resolveTitleId(input.titleId);
    try {
      const item = await prisma.$transaction(async (tx) => {
        await lockUserWatchlists(tx, user.id);
        // Liste erneut im Lock prüfen (könnte inzwischen gelöscht sein).
        const list = await tx.watchlist.findFirst({ where: { id, userId: user.id } });
        if (!list) {
          throw notFound();
        }
        const count = await tx.watchlistItem.count({ where: { watchlistId: id } });
        if (count >= MAX_ITEMS_PER_WATCHLIST) {
          throw watchlistFull();
        }
        const now = new Date();
        const created = await tx.watchlistItem.create({
          data: {
            watchlistId: id,
            titleId,
            status: input.status,
            watchedAt: watchedAtOnCreate(input.status, now),
          },
          select: watchlistItemSelect,
        });
        // Serie als gesehen hinzugefügt: ausgestrahlte Episoden in derselben Transaktion abhaken.
        if (input.status === WatchStatus.WATCHED && input.titleId.type === "tv") {
          await markAllAiredEpisodesWatched(tx, user.id, titleId, now, now);
        }
        return created;
      });
      return reply.status(201).send({ item: toItemDto(item) });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw alreadyInList();
      }
      throw error;
    }
  });

  app.patch("/watchlists/:id/items/:itemId", async (request) => {
    const user = getAuthUser(request);
    const { id, itemId } = itemParams.parse(request.params);
    const input = updateItemSchema.parse(request.body);
    try {
      const item = await prisma.$transaction(async (tx) => {
        await lockUserWatchlists(tx, user.id);
        const current = await tx.watchlistItem.findFirst({
          where: { id: itemId, watchlistId: id, watchlist: { userId: user.id } },
          select: { id: true, status: true, titleId: true, title: { select: { type: true } } },
        });
        if (!current) {
          throw notFound("Eintrag nicht gefunden.");
        }
        let watchlistId: string | undefined;
        if (input.watchlistId !== undefined && input.watchlistId !== id) {
          const target = await tx.watchlist.findFirst({
            where: { id: input.watchlistId, userId: user.id },
            select: { id: true },
          });
          if (!target) {
            throw notFound("Ziel-Watchlist nicht gefunden.");
          }
          const count = await tx.watchlistItem.count({ where: { watchlistId: target.id } });
          if (count >= MAX_ITEMS_PER_WATCHLIST) {
            throw watchlistFull();
          }
          watchlistId = target.id;
        }
        const now = new Date();
        const statusChanged = input.status !== undefined && input.status !== current.status;
        const updated = await tx.watchlistItem.update({
          where: { id: current.id },
          data: {
            status: input.status,
            watchlistId,
            // Neuer Status oder andere Liste: der Platz in der Reihenfolge gilt nicht mehr.
            ...(statusChanged || watchlistId !== undefined ? { position: null } : {}),
            watchedAt: watchedAtOnStatusChange(current.status, input.status, now),
          },
          select: watchlistItemSelect,
        });
        // Nur ein echter Wechsel zu WATCHED hakt die Episoden ab; der Rückweg lässt sie stehen.
        if (
          input.status === WatchStatus.WATCHED &&
          current.status !== WatchStatus.WATCHED &&
          current.title.type === TitleType.TV
        ) {
          await markAllAiredEpisodesWatched(tx, user.id, current.titleId, now, now);
        }
        return updated;
      });
      return { item: toItemDto(item) };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw alreadyInList();
      }
      throw error;
    }
  });

  /**
   * Schaureihenfolge von «Geplant» speichern. `itemIds` muss genau die geplanten Einträge der Liste
   * enthalten; sonst 409 (z. B. weil ein anderes Gerät die Liste inzwischen geändert hat).
   */
  app.put("/watchlists/:id/planned-order", async (request) => {
    const user = getAuthUser(request);
    const { id } = listParams.parse(request.params);
    const { itemIds } = reorderPlannedSchema.parse(request.body);
    const items = await prisma.$transaction(async (tx) => {
      await lockUserWatchlists(tx, user.id);
      const list = await tx.watchlist.findFirst({ where: { id, userId: user.id } });
      if (!list) {
        throw notFound();
      }
      const planned = await tx.watchlistItem.findMany({
        where: { watchlistId: id, status: WatchStatus.PLANNED },
        select: { id: true },
      });
      const plannedIds = new Set(planned.map((item) => item.id));
      if (plannedIds.size !== itemIds.length || itemIds.some((itemId) => !plannedIds.has(itemId))) {
        throw new ApiError(
          409,
          "PLANNED_ORDER_OUTDATED",
          "Die Liste hat sich inzwischen geändert. Bitte lade die Seite neu.",
        );
      }
      if (itemIds.length > 0) {
        // Eine Abfrage für alle Positionen statt einem Update pro Eintrag.
        const rows = itemIds.map((itemId, index) => Prisma.sql`(${itemId}, ${index}::int)`);
        await tx.$executeRaw`
          UPDATE "WatchlistItem" AS item
          SET "position" = data.position, "updatedAt" = NOW()
          FROM (VALUES ${Prisma.join(rows)}) AS data(id, position)
          WHERE item.id = data.id AND item."watchlistId" = ${id}`;
      }
      return tx.watchlistItem.findMany({
        where: { watchlistId: id, status: WatchStatus.PLANNED },
        select: watchlistItemSelect,
        orderBy: watchlistItemOrder,
      });
    });
    return { items: items.map(toItemDto) };
  });

  app.delete("/watchlists/:id/items/:itemId", async (request, reply) => {
    const user = getAuthUser(request);
    const { id, itemId } = itemParams.parse(request.params);
    const { count } = await prisma.watchlistItem.deleteMany({
      where: { id: itemId, watchlistId: id, watchlist: { userId: user.id } },
    });
    if (count === 0) {
      throw notFound("Eintrag nicht gefunden.");
    }
    return reply.status(204).send();
  });

  app.get("/titles/:id/watchlist-membership", async (request) => {
    const user = getAuthUser(request);
    const { id: title } = titleParams.parse(request.params);
    const items = await prisma.watchlistItem.findMany({
      where: {
        title: { type: toTitleType(title.type), tmdbId: title.tmdbId },
        watchlist: { userId: user.id },
      },
      select: {
        id: true,
        status: true,
        watchlist: { select: { id: true, name: true, isDefault: true } },
      },
      orderBy: [{ watchlist: { isDefault: "desc" } }, { watchlist: { createdAt: "asc" } }],
    });
    return {
      titleId: title.raw,
      memberships: items.map((item) => ({
        watchlistId: item.watchlist.id,
        watchlistName: item.watchlist.name,
        isDefault: item.watchlist.isDefault,
        itemId: item.id,
        status: item.status,
      })),
    };
  });
};
