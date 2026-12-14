import { type PrismaClient, Prisma, TitleType } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { parseTitleId, type ParsedTitleId } from "../catalog/ids.js";
import { ApiError } from "../http/errors.js";
import {
  DEFAULT_ALERT_PREFERENCES,
  MAX_REMINDER_DAYS_BEFORE,
  resolveAlertSettings,
  type AlertPreferences,
  type TitleAlertOverrides,
} from "./settings.js";

export interface AlertRoutesOptions {
  prisma: PrismaClient;
}

const reminderDaysSchema = z
  .number({ error: "reminderDaysBefore muss eine Ganzzahl oder null sein." })
  .int("reminderDaysBefore muss eine Ganzzahl sein.")
  .min(0, "reminderDaysBefore muss mindestens 0 sein.")
  .max(
    MAX_REMINDER_DAYS_BEFORE,
    `reminderDaysBefore darf höchstens ${MAX_REMINDER_DAYS_BEFORE} sein.`,
  )
  .nullable();

/** PUT /alerts/preferences: nicht angegebene Felder bleiben unverändert. */
export const preferencesBodySchema = z.strictObject({
  newSeason: z.boolean().optional(),
  newEpisode: z.boolean().optional(),
  releaseDate: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  reminderDaysBefore: reminderDaysSchema.optional(),
});

/**
 * PUT /titles/:id/alert-settings: nicht angegebene Felder bleiben unverändert, null übernimmt
 * den globalen Wert. reminderDaysBefore ist nur zusammen mit reminderOverride=true erlaubt.
 */
export const titleAlertSettingsBodySchema = z
  .strictObject({
    enabled: z.boolean().optional(),
    newSeason: z.boolean().nullable().optional(),
    newEpisode: z.boolean().nullable().optional(),
    releaseDate: z.boolean().nullable().optional(),
    reminderOverride: z.boolean().optional(),
    reminderDaysBefore: reminderDaysSchema.optional(),
  })
  .refine((body) => body.reminderDaysBefore === undefined || body.reminderOverride === true, {
    path: ["reminderDaysBefore"],
    message: "reminderDaysBefore ist nur zusammen mit reminderOverride=true erlaubt.",
  });

export const titleParamsSchema = z.object({
  id: z.string().transform((value, ctx): ParsedTitleId & { raw: string } => {
    const parsed = parseTitleId(value);
    if (!parsed) {
      ctx.addIssue({
        code: "custom",
        message: "Ungültige Titel-ID (Format movie-123 oder tv-123).",
      });
      return z.NEVER;
    }
    return { ...parsed, raw: value };
  }),
});

const preferencesSelect = {
  newSeason: true,
  newEpisode: true,
  releaseDate: true,
  emailEnabled: true,
  reminderDaysBefore: true,
} as const satisfies Prisma.UserAlertPreferencesSelect;

const titleSettingSelect = {
  enabled: true,
  newSeason: true,
  newEpisode: true,
  releaseDate: true,
  reminderOverride: true,
  reminderDaysBefore: true,
} as const satisfies Prisma.TitleAlertSettingSelect;

const DEFAULT_TITLE_OVERRIDES: Readonly<TitleAlertOverrides> = Object.freeze({
  enabled: false,
  newSeason: null,
  newEpisode: null,
  releaseDate: null,
  reminderOverride: false,
  reminderDaysBefore: null,
});

function notFound(message: string): ApiError {
  return new ApiError(404, "NOT_FOUND", message);
}

/** Fremdschlüsselverletzung: Titel wurde zwischen Prüfung und Schreiben gelöscht. */
function isForeignKeyViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003";
}

/**
 * Alert-Einstellungen des angemeldeten Users (alle Routen hinter requireAuth, CSRF/Origin-Prüfung
 * global in app.ts). Jede Abfrage filtert auf den angemeldeten User.
 */
export const alertRoutes: FastifyPluginAsync<AlertRoutesOptions> = async (app, options) => {
  const { prisma } = options;

  app.addHook("preHandler", app.requireAuth);

  async function loadPreferences(userId: string): Promise<AlertPreferences> {
    const prefs = await prisma.userAlertPreferences.findUnique({
      where: { userId },
      select: preferencesSelect,
    });
    return prefs ?? { ...DEFAULT_ALERT_PREFERENCES };
  }

  async function requireTitle(title: ParsedTitleId): Promise<string> {
    const row = await prisma.title.findUnique({
      where: {
        type_tmdbId: {
          type: title.type === "movie" ? TitleType.MOVIE : TitleType.TV,
          tmdbId: title.tmdbId,
        },
      },
      select: { id: true },
    });
    if (!row) {
      throw notFound("Titel nicht gefunden.");
    }
    return row.id;
  }

  async function titleSettingsResponse(userId: string, titleDbId: string, publicId: string) {
    const [prefs, setting] = await Promise.all([
      loadPreferences(userId),
      prisma.titleAlertSetting.findUnique({
        where: { userId_titleId: { userId, titleId: titleDbId } },
        select: titleSettingSelect,
      }),
    ]);
    return {
      titleId: publicId,
      /** Gespeicherte Overrides; ohne Datensatz die Defaults (Alerts für den Titel aus). */
      overrides: setting ?? { ...DEFAULT_TITLE_OVERRIDES },
      isCustomized: setting !== null,
      effective: resolveAlertSettings(prefs, setting),
    };
  }

  app.get("/alerts/preferences", async (request) => {
    const user = getAuthUser(request);
    return loadPreferences(user.id);
  });

  app.put("/alerts/preferences", async (request) => {
    const user = getAuthUser(request);
    const body = preferencesBodySchema.parse(request.body ?? {});
    return prisma.userAlertPreferences.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...body },
      update: body,
      select: preferencesSelect,
    });
  });

  app.get("/titles/:id/alert-settings", async (request) => {
    const user = getAuthUser(request);
    const { id } = titleParamsSchema.parse(request.params);
    const titleDbId = await requireTitle(id);
    return titleSettingsResponse(user.id, titleDbId, id.raw);
  });

  app.put("/titles/:id/alert-settings", async (request) => {
    const user = getAuthUser(request);
    const { id } = titleParamsSchema.parse(request.params);
    const body = titleAlertSettingsBodySchema.parse(request.body ?? {});
    const titleDbId = await requireTitle(id);

    // Ohne aktiven Reminder-Override ist kein eigener Abstand gespeichert.
    const data = body.reminderOverride === false ? { ...body, reminderDaysBefore: null } : body;

    try {
      await prisma.titleAlertSetting.upsert({
        where: { userId_titleId: { userId: user.id, titleId: titleDbId } },
        create: { userId: user.id, titleId: titleDbId, ...data },
        update: data,
        select: { id: true },
      });
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw notFound("Titel nicht gefunden.");
      }
      throw error;
    }
    return titleSettingsResponse(user.id, titleDbId, id.raw);
  });

  app.delete("/titles/:id/alert-settings", async (request, reply) => {
    const user = getAuthUser(request);
    const { id } = titleParamsSchema.parse(request.params);
    const titleDbId = await requireTitle(id);
    await prisma.titleAlertSetting.deleteMany({ where: { userId: user.id, titleId: titleDbId } });
    return reply.status(204).send();
  });
};
