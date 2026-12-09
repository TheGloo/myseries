import { getPrisma } from "@myseries/db";
import { pino } from "pino";
import { alertEmailConfigFromEnv } from "./alerts/email.js";
import { createAlertsLock, runAlerts } from "./alerts/run.js";
import { startAlertsScheduler } from "./alerts/scheduler.js";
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
const alertsLock = createAlertsLock(prisma, {
  onReleaseError: (error) =>
    logger.warn(
      {
        event: "alerts.lock_release_failed",
        errorClass: error instanceof Error ? error.name : typeof error,
      },
      "Alerts: Advisory Lock konnte nicht sauber freigegeben werden",
    ),
});
// Mailer einmal erzeugen (SMTP-Verbindungen werden über die Läufe wiederverwendet).
const alertEmail = alertEmailConfigFromEnv(env);
const alertsScheduler = startAlertsScheduler({
  config: { enabled: env.ALERTS_ENABLED, intervalMinutes: env.ALERTS_INTERVAL_MINUTES },
  run: (signal) =>
    runAlerts({
      prisma,
      lock: alertsLock,
      logger,
      timeZone: env.ALERTS_TIMEZONE,
      email: alertEmail,
      signal,
    }),
  logger,
});
const scheduler = startTrackerScheduler({
  config: trackerConfig,
  run: async (signal) => {
    try {
      return await tracker.run({ signal });
    } finally {
      // Neue ContentEvents direkt verteilen (auch nach einem teilweise fehlgeschlagenen Lauf).
      alertsScheduler.trigger();
    }
  },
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
    await alertsScheduler.stop();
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
    alerts: {
      enabled: env.ALERTS_ENABLED,
      intervalMinutes: env.ALERTS_INTERVAL_MINUTES,
      timeZone: env.ALERTS_TIMEZONE,
    },
  },
  "Worker gestartet",
);
