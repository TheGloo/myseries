import type { PrismaClient } from "@myseries/db";
import { createAdvisoryLock, type RunLock } from "../tracker/lock.js";
import type { TrackerLogger } from "../tracker/run.js";
import { DEFAULT_ALERTS_TIMEZONE } from "./dates.js";
import { sendAlertEmails, type AlertEmailConfig } from "./email.js";
import { fanOutContentEvents } from "./fanout.js";
import { createDueReminders } from "./reminders.js";

/** Fester Schlüssel des Postgres Advisory Locks für den Alerts-Lauf (≠ Tracker). */
export const ALERTS_LOCK_KEY = 4_242_024n;

/** Maximale Haltedauer des Locks für einen Alerts-Lauf. */
export const ALERTS_LOCK_MAX_HOLD_MS = 60 * 60 * 1000;

export type AlertsLogger = TrackerLogger;

/** Kontext für nachgelagerte Schritte (z. B. Mail-Versand). */
export interface AlertsStepContext {
  prisma: PrismaClient;
  now: () => Date;
  signal?: AbortSignal;
}

export interface RunAlertsOptions {
  prisma: PrismaClient;
  /** Verhindert parallele Läufe (Postgres Advisory Lock). */
  lock: RunLock;
  logger: AlertsLogger;
  /** Zeitzone für Erinnerungen (ALERTS_TIMEZONE), Default Europe/Zurich. */
  timeZone?: string;
  /** Injizierbare Uhr (Tests). */
  now?: () => Date;
  batchSize?: number;
  signal?: AbortSignal;
  /** E-Mail-Sammelversand als dritter Schritt; ohne Angabe werden keine Mails verschickt. */
  email?: AlertEmailConfig;
  /** Optionaler Schritt nach Fan-out, Erinnerungen und Mail-Versand. */
  afterNotifications?: (context: AlertsStepContext) => Promise<unknown>;
}

export interface AlertsRunSummary {
  status: "completed" | "aborted";
  startedAt: string;
  durationMs: number;
  /** Verarbeitete ContentEvents. */
  events: number;
  /** Neu erzeugte Notifications aus ContentEvents. */
  eventNotifications: number;
  /** Geprüfte künftige Termine. */
  reminderDates: number;
  /** Neu erzeugte Erinnerungen. */
  reminders: number;
  /** Erfolgreich versendete Sammelmails. */
  emailsSent: number;
  /** Fehlgeschlagene Sammelmails (werden im nächsten Lauf erneut versucht). */
  emailsFailed: number;
  /** Per Mail zugestellte Notifications. */
  emailedNotifications: number;
}

export type AlertsRunResult = { status: "skipped" } | AlertsRunSummary;

/** Advisory Lock des Alerts-Laufs (eigener Schlüssel, unabhängig vom Tracker). */
export function createAlertsLock(
  prisma: PrismaClient,
  options: { key?: bigint; onReleaseError?: (error: unknown) => void } = {},
): RunLock {
  return createAdvisoryLock(prisma, {
    key: options.key ?? ALERTS_LOCK_KEY,
    maxHoldMs: ALERTS_LOCK_MAX_HOLD_MS,
    onReleaseError: options.onReleaseError,
  });
}

/**
 * Ein Alerts-Lauf unter Advisory Lock: zuerst Fan-out der ContentEvents, dann fällige
 * Erinnerungen, dann der E-Mail-Sammelversand (falls `email` gesetzt), danach der optionale Hook. Hält ein anderer Prozess den Lock, wird der
 * Lauf übersprungen. Pro Lauf genau eine strukturierte Logzeile (alerts.summary bzw.
 * alerts.skipped). Wirft bei Fehlern (z. B. DB nicht erreichbar).
 */
export async function runAlerts(options: RunAlertsOptions): Promise<AlertsRunResult> {
  const { logger } = options;
  const outcome = await options.lock.run(() => runLocked(options));
  if (!outcome.acquired) {
    logger.info(
      { event: "alerts.skipped" },
      "Alerts-Lauf übersprungen: ein anderer Lauf ist aktiv",
    );
    return { status: "skipped" };
  }
  return outcome.value;
}

async function runLocked(options: RunAlertsOptions): Promise<AlertsRunSummary> {
  const { prisma, logger, signal } = options;
  const now = options.now ?? (() => new Date());
  const started = now();
  const summary: AlertsRunSummary = {
    status: "completed",
    startedAt: started.toISOString(),
    durationMs: 0,
    events: 0,
    eventNotifications: 0,
    reminderDates: 0,
    reminders: 0,
    emailsSent: 0,
    emailsFailed: 0,
    emailedNotifications: 0,
  };

  const fanout = await fanOutContentEvents({
    prisma,
    now,
    signal,
    batchSize: options.batchSize,
  });
  summary.events = fanout.events;
  summary.eventNotifications = fanout.notifications;

  if (!signal?.aborted) {
    const reminders = await createDueReminders({
      prisma,
      now,
      timeZone: options.timeZone ?? DEFAULT_ALERTS_TIMEZONE,
    });
    summary.reminderDates = reminders.dates;
    summary.reminders = reminders.reminders;
  }

  if (!signal?.aborted && options.email) {
    const emails = await sendAlertEmails({ ...options.email, prisma, now, signal });
    summary.emailsSent = emails.sent;
    summary.emailsFailed = emails.failed;
    summary.emailedNotifications = emails.notifications;
  }

  if (!signal?.aborted && options.afterNotifications) {
    await options.afterNotifications({ prisma, now, signal });
  }

  summary.status = signal?.aborted ? "aborted" : "completed";
  summary.durationMs = Math.max(0, now().getTime() - started.getTime());
  logger.info(
    { event: "alerts.summary", ...summary },
    summary.status === "aborted" ? "Alerts-Lauf abgebrochen" : "Alerts-Lauf abgeschlossen",
  );
  return summary;
}
