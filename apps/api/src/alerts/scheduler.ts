import type { AlertsLogger } from "./run.js";

export interface AlertsSchedulerConfig {
  /** ALERTS_ENABLED */
  enabled: boolean;
  /** ALERTS_INTERVAL_MINUTES */
  intervalMinutes: number;
}

export interface AlertsSchedulerOptions {
  config: AlertsSchedulerConfig;
  /** Führt einen Alerts-Lauf aus; das Signal wird beim Stoppen ausgelöst. */
  run: (signal: AbortSignal) => Promise<unknown>;
  logger: AlertsLogger;
}

export interface AlertsScheduler {
  /** `false`, wenn ALERTS_ENABLED=false. */
  readonly enabled: boolean;
  /**
   * Startet sofort einen Lauf (z. B. direkt nach einem Tracker-Lauf). Läuft gerade einer,
   * folgt genau ein weiterer Lauf direkt danach.
   */
  trigger(): void;
  /** Stoppt den Timer, bricht einen laufenden Lauf ab und wartet auf dessen Ende. */
  stop(): Promise<void>;
}

/**
 * Startet den periodischen Alerts-Lauf im Worker: erster Lauf sofort, danach alle
 * `intervalMinutes`, zusätzlich bei `trigger()`. Fehler eines Laufs beenden den Scheduler nicht.
 */
export function startAlertsScheduler(options: AlertsSchedulerOptions): AlertsScheduler {
  const { config, logger } = options;
  if (!config.enabled) {
    logger.info({ event: "alerts.disabled" }, "Alerts deaktiviert (ALERTS_ENABLED=false)");
    return { enabled: false, trigger: () => undefined, stop: () => Promise.resolve() };
  }

  const controller = new AbortController();
  let current: Promise<void> | undefined;
  let pending = false;

  const tick = (): void => {
    if (controller.signal.aborted) {
      return;
    }
    if (current) {
      pending = true;
      return;
    }
    current = options
      .run(controller.signal)
      .then(
        () => undefined,
        (error: unknown) => {
          logger.error(
            {
              event: "alerts.run_failed",
              errorClass: error instanceof Error ? error.name : typeof error,
            },
            "Alerts-Lauf abgebrochen",
          );
        },
      )
      .finally(() => {
        current = undefined;
        if (pending) {
          pending = false;
          tick();
        }
      });
  };

  const timer = setInterval(tick, config.intervalMinutes * 60 * 1000);
  logger.info(
    { event: "alerts.scheduled", intervalMinutes: config.intervalMinutes },
    "Alerts-Scheduler gestartet",
  );
  tick();

  return {
    enabled: true,
    trigger: tick,
    async stop() {
      clearInterval(timer);
      controller.abort();
      pending = false;
      // Ein Folgelauf wird nach dem Abbruch nicht mehr gestartet (tick prüft das Signal).
      while (current) {
        await current;
      }
    },
  };
}
