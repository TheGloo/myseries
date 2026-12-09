import { type PrismaClient, type Prisma, TitleType } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";
import { ApiError } from "../http/errors.js";

export interface NotificationRoutesOptions {
  prisma: PrismaClient;
}

/** Seitengrösse von GET /notifications. */
export const NOTIFICATIONS_PAGE_SIZE = 20;

/** Anzeigetyp einer Benachrichtigung (Ereignistyp bzw. Erinnerung). */
export type NotificationType =
  "NEW_SEASON" | "NEW_EPISODE" | "RELEASE_DATE" | "DATE_CHANGED" | "REMINDER";

const CONTENT_EVENT_TYPES = ["NEW_SEASON", "NEW_EPISODE", "RELEASE_DATE", "DATE_CHANGED"] as const;

export interface NotificationView {
  id: string;
  type: NotificationType;
  title: { id: PublicTitleId; name: string; type: "movie" | "tv" };
  seasonNumber: number | null;
  episodeNumber: number | null;
  /** Betroffener Termin (ISO), z. B. Ausstrahlung oder neuer Kinostart. */
  eventDate: string | null;
  /** Nur bei DATE_CHANGED: bisheriger Termin (ISO). */
  previousDate: string | null;
  /** Nur bei REMINDER: Tage bis zum Termin, gerechnet ab Erzeugung (0 = heute). */
  daysUntil: number | null;
  createdAt: string;
  readAt: string | null;
}

const booleanFlagSchema = z
  .enum(["0", "1", "true", "false"])
  .transform((v) => v === "1" || v === "true");

/** Opaker Cursor: base64url von `{createdAt ISO}|{id}` des letzten Eintrags der Vorseite. */
const cursorSchema = z
  .string()
  .max(200)
  .transform((value, ctx) => {
    const decoded = Buffer.from(value, "base64url").toString("utf8");
    const separator = decoded.indexOf("|");
    const createdAt = new Date(decoded.slice(0, separator));
    const id = decoded.slice(separator + 1);
    if (separator <= 0 || Number.isNaN(createdAt.getTime()) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
      ctx.addIssue({ code: "custom", message: "Ungültiger Cursor." });
      return z.NEVER;
    }
    return { createdAt, id };
  });

export const listQuerySchema = z.object({
  unread: booleanFlagSchema.optional(),
  cursor: cursorSchema.optional(),
});

export const notificationParamsSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, "Ungültige Benachrichtigungs-ID."),
});

export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`, "utf8").toString("base64url");
}

/**
 * Anzeigedaten aus `payload` (vom Erzeuger geschrieben). Alle Felder optional und tolerant
 * gelesen, damit ältere oder unvollständige Payloads die Liste nicht brechen.
 */
const payloadSchema = z
  .object({
    titleName: z.string().optional().catch(undefined),
    eventType: z.enum(CONTENT_EVENT_TYPES).optional().catch(undefined),
    seasonNumber: z.number().int().optional().catch(undefined),
    episodeNumber: z.number().int().optional().catch(undefined),
    eventDate: z.string().optional().catch(undefined),
    previousDate: z.string().optional().catch(undefined),
    daysBefore: z.number().int().min(0).optional().catch(undefined),
  })
  .catch({});

export const notificationSelect = {
  id: true,
  kind: true,
  eventDate: true,
  payload: true,
  createdAt: true,
  readAt: true,
  title: { select: { type: true, tmdbId: true, name: true } },
  contentEvent: {
    select: {
      type: true,
      seasonNumber: true,
      episodeNumber: true,
      eventDate: true,
      previousDate: true,
    },
  },
} as const satisfies Prisma.NotificationSelect;

export type NotificationRow = Prisma.NotificationGetPayload<{ select: typeof notificationSelect }>;

const DAY_MS = 86_400_000;

function utcDay(date: Date): number {
  return Math.floor(date.getTime() / DAY_MS);
}

function isoOrNull(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toNotificationView(row: NotificationRow): NotificationView {
  const payload = payloadSchema.parse(row.payload ?? {});
  const event = row.contentEvent;
  const type: NotificationType =
    row.kind === "REMINDER" ? "REMINDER" : (event?.type ?? payload.eventType ?? "RELEASE_DATE");
  const eventDate = isoOrNull(row.eventDate ?? event?.eventDate ?? payload.eventDate);

  let daysUntil: number | null = null;
  if (type === "REMINDER") {
    if (payload.daysBefore !== undefined) {
      daysUntil = payload.daysBefore;
    } else if (eventDate !== null) {
      daysUntil = Math.max(0, utcDay(new Date(eventDate)) - utcDay(row.createdAt));
    }
  }

  const mediaType = row.title.type === TitleType.MOVIE ? "movie" : "tv";
  return {
    id: row.id,
    type,
    title: {
      id: formatTitleId(mediaType, row.title.tmdbId),
      name: payload.titleName ?? row.title.name,
      type: mediaType,
    },
    seasonNumber: event?.seasonNumber ?? payload.seasonNumber ?? null,
    episodeNumber: event?.episodeNumber ?? payload.episodeNumber ?? null,
    eventDate,
    previousDate: isoOrNull(event?.previousDate ?? payload.previousDate),
    daysUntil,
    createdAt: row.createdAt.toISOString(),
    readAt: isoOrNull(row.readAt),
  };
}

/**
 * Benachrichtigungen des angemeldeten Users (alle Routen hinter requireAuth, CSRF/Origin-Prüfung
 * global in app.ts). Jede Abfrage filtert auf den angemeldeten User; fremde IDs ergeben 404.
 */
export const notificationRoutes: FastifyPluginAsync<NotificationRoutesOptions> = async (
  app,
  options,
) => {
  const { prisma } = options;

  app.addHook("preHandler", app.requireAuth);

  app.get("/notifications", async (request) => {
    const user = getAuthUser(request);
    const query = listQuerySchema.parse(request.query);

    const where: Prisma.NotificationWhereInput = { userId: user.id };
    if (query.unread) {
      where.readAt = null;
    }
    if (query.cursor) {
      const { createdAt, id } = query.cursor;
      where.OR = [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }];
    }

    const rows = await prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: NOTIFICATIONS_PAGE_SIZE + 1,
      select: notificationSelect,
    });

    const page = rows.slice(0, NOTIFICATIONS_PAGE_SIZE);
    const last = page.at(-1);
    return {
      notifications: page.map(toNotificationView),
      nextCursor:
        rows.length > NOTIFICATIONS_PAGE_SIZE && last
          ? encodeCursor(last.createdAt, last.id)
          : null,
    };
  });

  app.get("/notifications/unread-count", async (request) => {
    const user = getAuthUser(request);
    const count = await prisma.notification.count({ where: { userId: user.id, readAt: null } });
    return { count };
  });

  app.post("/notifications/read-all", async (request, reply) => {
    const user = getAuthUser(request);
    await prisma.notification.updateMany({
      where: { userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    return reply.status(204).send();
  });

  app.post("/notifications/:id/read", async (request, reply) => {
    const user = getAuthUser(request);
    const { id } = notificationParamsSchema.parse(request.params);
    const existing = await prisma.notification.findFirst({
      where: { id, userId: user.id },
      select: { readAt: true },
    });
    if (!existing) {
      throw new ApiError(404, "NOT_FOUND", "Benachrichtigung nicht gefunden.");
    }
    if (existing.readAt === null) {
      // Idempotent: bereits gelesene Einträge behalten ihren ersten Lesezeitpunkt.
      await prisma.notification.updateMany({
        where: { id, userId: user.id, readAt: null },
        data: { readAt: new Date() },
      });
    }
    return reply.status(204).send();
  });
};
