import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";

export interface BuildAppOptions {
  /** Logger-Konfiguration; ohne Angabe ist das Logging deaktiviert (z. B. in Tests). */
  logger?: FastifyServerOptions["logger"];
}

/** Pfade, die nie im Log erscheinen dürfen. */
export const redactPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  'res.headers["set-cookie"]',
];

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? false,
  });

  app.get("/health", async () => ({ status: "ok" as const }));

  return app;
}
