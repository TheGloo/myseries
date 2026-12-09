/**
 * Manueller Alerts-Lauf: `pnpm --filter api alerts:run`. Fan-out der offenen ContentEvents,
 * fällige Erinnerungen und E-Mail-Sammelversand (MAIL_TRANSPORT). Exit-Code 0 auch bei übersprungenem Lauf (Lock belegt), sonst 1 bei Fehler.
 */
import { getPrisma } from "@myseries/db";
import { pino } from "pino";
import { redactPaths } from "../app.js";
import { loadEnvOrExit } from "../env.js";
import { alertEmailConfigFromEnv } from "./email.js";
import { createAlertsLock, runAlerts } from "./run.js";

const env = loadEnvOrExit();
const logger = pino({ name: "alerts", level: env.LOG_LEVEL, redact: redactPaths });

const prisma = getPrisma();
const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
process.once("SIGTERM", () => controller.abort());

let exitCode = 0;
try {
  const result = await runAlerts({
    prisma,
    lock: createAlertsLock(prisma),
    logger,
    timeZone: env.ALERTS_TIMEZONE,
    email: alertEmailConfigFromEnv(env),
    signal: controller.signal,
  });
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  exitCode = 1;
  logger.error(
    {
      event: "alerts.run_failed",
      errorClass: error instanceof Error ? error.name : typeof error,
    },
    "Alerts-Lauf abgebrochen",
  );
} finally {
  await prisma.$disconnect().catch(() => undefined);
}
logger.flush();
process.exit(exitCode);
