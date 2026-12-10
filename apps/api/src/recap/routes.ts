import type { PrismaClient } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { ApiError } from "../http/errors.js";
import { isoWeekStart } from "../users/stats.service.js";
import { getWeeklyRecap, parseIsoWeek } from "./service.js";

export interface RecapRoutesOptions {
  prisma: PrismaClient;
}

const recapQuerySchema = z.object({ week: z.string().max(10).optional() });

/** Wochenrückblick: `GET /me/recap?week=2026-W50` (ohne `week` die aktuelle Woche). */
export const recapRoutes: FastifyPluginAsync<RecapRoutesOptions> = async (app, options) => {
  const { prisma } = options;

  app.addHook("preHandler", app.requireAuth);

  app.get("/me/recap", async (request) => {
    const user = getAuthUser(request);
    const { week } = recapQuerySchema.parse(request.query);
    const now = new Date();
    const current = isoWeekStart(now);
    const start = week === undefined ? current : parseIsoWeek(week);
    if (!start) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ungültige Woche (Format 2026-W50).");
    }
    if (start.getTime() > current.getTime()) {
      throw new ApiError(400, "VALIDATION_ERROR", "Die Woche liegt in der Zukunft.");
    }
    return getWeeklyRecap(prisma, user.id, start, now);
  });
};
