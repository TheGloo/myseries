import type { TrackerConfig } from "./config.js";
import type { TrackerLogger } from "./run.js";

export interface TrackerSchedulerOptions {
  config: Pick<TrackerConfig, "enabled" | "intervalHours">;
  /** Führt einen Lauf aus; das Signal wird beim Stoppen ausgelöst. */
  run: (signal: AbortSignal) => Promise<unknown>;
  logger: TrackerLogger;
}

export interface TrackerScheduler {
  /** `false`, wenn TRACKER_ENABLED=false. */
  readonly enabled: boolean;
  /** Stoppt den Timer, bricht einen laufenden Lauf ab und wartet auf dessen Ende. */
  stop(): Promise<void>;
}

/**
 * Startet den periodischen Tracker im Worker: erster Lauf sofort, danach alle
 * `intervalHours`. Überlappt ein Tick mit einem noch laufenden Lauf, wird er
 * ausgelassen. Fehler eines Laufs beenden den Scheduler nicht.
 */
export function startTrackerScheduler(options: TrackerSchedulerOptions): TrackerScheduler {
  const { config, logger } = options;
  if (!config.enabled) {
    logger.info({ event: "tracker.disabled" }, "Tracker deaktiviert (TRACKER_ENABLED=false)");
    return { enabled: false, stop: () => Promise.resolve() };
  }

  const intervalMs = config.intervalHours * 60 * 60 * 1000;
  const controller = new AbortController();
  let current: Promise<void> | undefined;

  const tick = (): void => {
    if (controller.signal.aborted) {
      return;
    }
    if (current) {
      logger.warn(
        { event: "tracker.overlap" },
        "Tracker-Lauf ausgelassen: vorheriger Lauf läuft noch",
      );
      return;
    }
    current = options
      .run(controller.signal)
      .then(
        () => undefined,
        (error: unknown) => {
          logger.error(
            {
              event: "tracker.run_failed",
              errorClass: error instanceof Error ? error.name : typeof error,
            },
            "Tracker-Lauf abgebrochen",
          );
        },
      )
      .finally(() => {
        current = undefined;
      });
  };

  const timer = setInterval(tick, intervalMs);
  logger.info(
    { event: "tracker.scheduled", intervalHours: config.intervalHours },
    "Tracker-Scheduler gestartet",
  );
  tick();

  return {
    enabled: true,
    async stop() {
      clearInterval(timer);
      controller.abort();
      await current;
    },
  };
}
