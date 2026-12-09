import type { PrismaClient } from "@myseries/db";
import { CatalogService } from "../catalog/service.js";
import type { Env } from "../env.js";
import { createTmdbClientFromEnv } from "../tmdb/index.js";
import type { TrackerConfig } from "./config.js";
import { createAdvisoryLock } from "./lock.js";
import {
  watchlistTitlesSource,
  createRedactor,
  runTracker,
  type TrackedTitleSource,
  type TrackerLogger,
  type TrackerRunResult,
} from "./run.js";

export interface TrackerRunnerOptions {
  env: Pick<Env, "TMDB_API_KEY" | "TMDB_LANGUAGE" | "TMDB_REGION">;
  config: Pick<TrackerConfig, "concurrency" | "delayMs">;
  prisma: PrismaClient;
  logger: TrackerLogger;
}

export interface TrackerRunner {
  run(options?: { signal?: AbortSignal; source?: TrackedTitleSource }): Promise<TrackerRunResult>;
}

/** Verdrahtet TMDB-Client, Katalog-Sync, Advisory Lock und Standardquelle aus der Umgebung. */
export function createTrackerRunner(options: TrackerRunnerOptions): TrackerRunner {
  const { env, config, prisma, logger } = options;
  const tmdb = createTmdbClientFromEnv(env, {
    maxConcurrency: config.concurrency,
    onInvalidSeason: (info) =>
      logger.warn(
        { event: "tracker.invalid_season", ...info },
        "Tracker: TMDB-Staffel passt nicht zum Schema, übernehme sie ohne Episoden",
      ),
  });
  const catalog = new CatalogService({ tmdb, prisma });
  const redact = createRedactor([env.TMDB_API_KEY]);
  const lock = createAdvisoryLock(prisma, {
    onReleaseError: (error) =>
      logger.warn(
        { event: "tracker.lock_release_failed", errorClass: errorClass(error) },
        "Tracker: Advisory Lock konnte nicht sauber freigegeben werden",
      ),
  });
  const defaultSource = watchlistTitlesSource(prisma);

  return {
    run: (runOptions = {}) =>
      runTracker({
        source: runOptions.source ?? defaultSource,
        sync: (id) => catalog.syncTitle(id),
        lock,
        logger,
        concurrency: config.concurrency,
        delayMs: config.delayMs,
        signal: runOptions.signal,
        redact,
      }),
  };
}

function errorClass(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}
