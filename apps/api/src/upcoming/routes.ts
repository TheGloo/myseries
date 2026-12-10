import type { PrismaClient } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { getAuthUser } from "../auth/plugin.js";
import { getUpcoming } from "./service.js";

export interface UpcomingRoutesOptions {
  prisma: PrismaClient;
}

/** «Demnächst»: `GET /me/upcoming` (nur mit Session). */
export const upcomingRoutes: FastifyPluginAsync<UpcomingRoutesOptions> = async (app, options) => {
  const { prisma } = options;

  app.addHook("preHandler", app.requireAuth);

  app.get("/me/upcoming", async (request) => {
    const user = getAuthUser(request);
    return getUpcoming(prisma, user.id);
  });
};
