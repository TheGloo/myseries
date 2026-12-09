import { getPrisma } from "@myseries/db";
import { pino } from "pino";
import { redactPaths } from "./app.js";
import { loadEnvOrExit } from "./env.js";
import { loadTrackerConfig } from "./tracker/config.js";
import { startTrackerScheduler } from "./tracker/scheduler.js";
import { createTrackerRunner } from "./tracker/setup.js";

const env = loadEnvOrExit();

const logger = pino({ name: "worker", level: env.LOG_LEVEL, redact: redactPaths });

const { config: trackerConfig, invalid } = loadTrackerConfig();
for (const name of invalid) {
  logger.warn({ variable: name }, "Ungültiger Wert, Default wird verwendet");
}

const prisma = getPrisma();
const tracker = createTrackerRunner({ env, config: trackerConfig, prisma, logger });
const scheduler = startTrackerScheduler({
  config: trackerConfig,
  run: (signal) => tracker.run({ signal }),
  logger,
});

/** Heartbeat; hält den Prozess auch bei deaktiviertem Tracker am Leben. */
const TICK_INTERVAL_MS = 60_000;

const heartbeat = setInterval(() => {
  logger.debug("Worker-Tick");
}, TICK_INTERVAL_MS);

let stopping = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (stopping) {
    return;
  }
  stopping = true;
  logger.info({ signal }, "Worker wird beendet");
  clearInterval(heartbeat);
  let exitCode = 0;
  try {
    // Laufender Tracker-Lauf beendet die aktuellen Titel und stoppt dann.
    await scheduler.stop();
    await prisma.$disconnect();
  } catch (error) {
    exitCode = 1;
    logger.error(
      { errorClass: error instanceof Error ? error.name : typeof error },
      "Fehler beim Beenden",
    );
  }
  logger.flush();
  process.exit(exitCode);
}

process.once("SIGINT", (signal) => void shutdown(signal));
process.once("SIGTERM", (signal) => void shutdown(signal));

logger.info(
  {
    nodeEnv: env.NODE_ENV,
    tracker: { enabled: trackerConfig.enabled, intervalHours: trackerConfig.intervalHours },
  },
  "Worker gestartet",
);
