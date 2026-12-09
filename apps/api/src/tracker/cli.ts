/**
 * Manueller Tracker-Lauf: `pnpm --filter api tracker:run [--title <type-tmdbId>]`.
 * Exit-Code 0 auch bei einzelnen fehlgeschlagenen Titeln oder übersprungenem
 * Lauf (Lock belegt); ungleich 0 nur bei Gesamtabbruch.
 */
import { getPrisma } from "@myseries/db";
import { pino } from "pino";
import { redactPaths } from "../app.js";
import { loadEnvOrExit } from "../env.js";
import { parseTrackerArgs, TRACKER_CLI_USAGE, TrackerCliArgsError } from "./cli-args.js";
import { loadTrackerConfig } from "./config.js";
import { createRedactor } from "./run.js";
import { createTrackerRunner } from "./setup.js";

let args;
try {
  args = parseTrackerArgs(process.argv.slice(2));
} catch (error) {
  if (error instanceof TrackerCliArgsError) {
    console.error(`${error.message}\n${TRACKER_CLI_USAGE}`);
    process.exit(2);
  }
  throw error;
}

const env = loadEnvOrExit();
const logger = pino({ name: "tracker", level: env.LOG_LEVEL, redact: redactPaths });
const { config, invalid } = loadTrackerConfig();
for (const name of invalid) {
  logger.warn({ variable: name }, "Ungültiger Wert, Default wird verwendet");
}

const prisma = getPrisma();
const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
process.once("SIGTERM", () => controller.abort());

let exitCode = 0;
try {
  const tracker = createTrackerRunner({ env, config, prisma, logger });
  const title = args.title;
  const result = await tracker.run({
    signal: controller.signal,
    source: title ? () => Promise.resolve([title]) : undefined,
  });
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  exitCode = 1;
  logger.error(
    {
      event: "tracker.run_failed",
      errorClass: error instanceof Error ? error.name : typeof error,
      reason: createRedactor([
        env.TMDB_API_KEY,
        env.DATABASE_URL,
        databasePassword(env.DATABASE_URL),
      ])(error instanceof Error ? error.message : String(error)),
    },
    "Tracker-Lauf abgebrochen",
  );
} finally {
  await prisma.$disconnect().catch(() => undefined);
}
logger.flush();
process.exit(exitCode);

function databasePassword(url: string): string | undefined {
  try {
    return decodeURIComponent(new URL(url).password) || undefined;
  } catch {
    return undefined;
  }
}
