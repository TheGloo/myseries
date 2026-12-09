import { pino } from "pino";
import { redactPaths } from "./app.js";
import { loadEnvOrExit } from "./env.js";

const env = loadEnvOrExit();

const logger = pino({ name: "worker", level: env.LOG_LEVEL, redact: redactPaths });

/** Intervall, in dem der Worker künftig Jobs abarbeitet (vorerst nur Heartbeat). */
const TICK_INTERVAL_MS = 60_000;

const timer = setInterval(() => {
  logger.debug("Worker-Tick");
}, TICK_INTERVAL_MS);

let stopping = false;

function shutdown(signal: NodeJS.Signals): void {
  if (stopping) {
    return;
  }
  stopping = true;
  logger.info({ signal }, "Worker wird beendet");
  clearInterval(timer);
  logger.flush();
  process.exit(0);
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

logger.info({ nodeEnv: env.NODE_ENV }, "Worker gestartet");
