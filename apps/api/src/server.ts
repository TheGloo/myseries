import { resolveUnsubscribeSecret } from "./alerts/unsubscribe.js";
import { buildApp, redactPaths } from "./app.js";
import { loadEnvOrExit } from "./env.js";
import { createMailerFromEnv } from "./mail/mailer.js";
import { createTmdbClientFromEnv } from "./tmdb/index.js";

const env = loadEnvOrExit();

const app = buildApp({
  logger: { level: env.LOG_LEVEL, redact: redactPaths },
  config: {
    webUrl: env.WEB_URL,
    cookieSecure: env.COOKIE_SECURE,
    trustProxy: env.TRUST_PROXY,
    proxySecret: env.PROXY_SECRET,
    unsubscribeSecret: resolveUnsubscribeSecret(env.ALERTS_UNSUBSCRIBE_SECRET),
    production: env.NODE_ENV === "production",
  },
  tmdb: createTmdbClientFromEnv(env, {
    // Wird erst bei Requests aufgerufen, dann ist `app` gesetzt.
    onInvalidSeason: (info) =>
      app.log.warn(info, "TMDB-Staffel passt nicht zum Schema, übernehme sie ohne Episoden"),
  }),
  titleCacheTtlHours: env.TITLE_CACHE_TTL_HOURS,
  mailer: createMailerFromEnv(env),
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, "Server wird beendet");
    app
      .close()
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        app.log.error({ err: error }, "Fehler beim Beenden");
        process.exit(1);
      });
  });
}

try {
  await app.listen({ port: env.PORT, host: env.HOST });
} catch (error) {
  app.log.error({ err: error }, "Server konnte nicht gestartet werden");
  process.exit(1);
}
