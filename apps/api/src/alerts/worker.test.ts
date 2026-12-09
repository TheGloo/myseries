import type { PrismaClient } from "@myseries/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryLock } from "../tracker/lock.js";
import { dayNumber, isValidTimeZone, localDateKey, utcDateKey, utcMidnight } from "./dates.js";
import { isReminderDue, reminderDedupeKey } from "./reminders.js";
import { runAlerts, type AlertsLogger } from "./run.js";
import { startAlertsScheduler } from "./scheduler.js";

const MINUTE = 60 * 1000;

function silentLogger(): AlertsLogger & { [K in keyof AlertsLogger]: ReturnType<typeof vi.fn> } {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

describe("Datumsfunktionen", () => {
  it("bestimmt das Kalenderdatum in der Zeitzone", () => {
    const lateEvening = new Date("2026-12-16T23:30:00.000Z");
    expect(localDateKey(lateEvening, "Europe/Zurich")).toBe("2026-12-17");
    expect(localDateKey(lateEvening, "UTC")).toBe("2026-12-16");
    // Sommerzeit (UTC+2)
    expect(localDateKey(new Date("2026-07-01T22:30:00.000Z"), "Europe/Zurich")).toBe("2026-07-02");
    expect(localDateKey(new Date("2026-07-01T21:30:00.000Z"), "Europe/Zurich")).toBe("2026-07-01");
  });

  it("rechnet mit Kalenderdaten", () => {
    expect(utcDateKey(new Date("2026-12-20T00:00:00.000Z"))).toBe("2026-12-20");
    expect(dayNumber("2026-12-20") - dayNumber("2026-12-17")).toBe(3);
    expect(dayNumber("2027-01-01") - dayNumber("2026-12-31")).toBe(1);
    expect(utcMidnight("2026-12-31", 1).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("erkennt gültige Zeitzonen", () => {
    expect(isValidTimeZone("Europe/Zurich")).toBe(true);
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus")).toBe(false);
  });
});

describe("isReminderDue", () => {
  it("daysBefore=3: fällig von T-3 bis T", () => {
    expect(isReminderDue("2026-12-16", "2026-12-20", 3)).toBe(false);
    expect(isReminderDue("2026-12-17", "2026-12-20", 3)).toBe(true);
    expect(isReminderDue("2026-12-18", "2026-12-20", 3)).toBe(true);
    expect(isReminderDue("2026-12-20", "2026-12-20", 3)).toBe(true);
    expect(isReminderDue("2026-12-21", "2026-12-20", 3)).toBe(false);
  });

  it("daysBefore=0: nur am Termin", () => {
    expect(isReminderDue("2026-12-19", "2026-12-20", 0)).toBe(false);
    expect(isReminderDue("2026-12-20", "2026-12-20", 0)).toBe(true);
    expect(isReminderDue("2026-12-21", "2026-12-20", 0)).toBe(false);
  });

  it("Schlüssel enthält Termin und Abstand", () => {
    expect(reminderDedupeKey("episode:e1", "2026-12-20", 3)).toBe(
      "reminder:episode:e1:2026-12-20:3",
    );
  });
});

describe("runAlerts", () => {
  it("überspringt den Lauf, wenn der Lock belegt ist", async () => {
    const lock = createInMemoryLock();
    const logger = silentLogger();
    const prisma = {} as PrismaClient; // wird beim übersprungenen Lauf nicht verwendet

    const outcome = await lock.run(() => runAlerts({ prisma, lock, logger }));

    expect(outcome).toEqual({ acquired: true, value: { status: "skipped" } });
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith({ event: "alerts.skipped" }, expect.any(String));
  });
});

describe("startAlertsScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("ist deaktiviert mit ALERTS_ENABLED=false", async () => {
    const run = vi.fn(() => Promise.resolve());
    const scheduler = startAlertsScheduler({
      config: { enabled: false, intervalMinutes: 60 },
      run,
      logger: silentLogger(),
    });
    scheduler.trigger();
    await vi.advanceTimersByTimeAsync(120 * MINUTE);
    expect(scheduler.enabled).toBe(false);
    expect(run).not.toHaveBeenCalled();
    await scheduler.stop();
  });

  it("läuft sofort und dann im Intervall", async () => {
    const run = vi.fn(() => Promise.resolve());
    const scheduler = startAlertsScheduler({
      config: { enabled: true, intervalMinutes: 60 },
      run,
      logger: silentLogger(),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(run).toHaveBeenCalledTimes(2);
    await scheduler.stop();
    await vi.advanceTimersByTimeAsync(120 * MINUTE);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("trigger() startet einen Lauf; während eines Laufs folgt genau ein weiterer", async () => {
    const resolvers: (() => void)[] = [];
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const scheduler = startAlertsScheduler({
      config: { enabled: true, intervalMinutes: 60 },
      run,
      logger: silentLogger(),
    });
    expect(run).toHaveBeenCalledTimes(1);

    scheduler.trigger();
    scheduler.trigger();
    expect(run).toHaveBeenCalledTimes(1);

    resolvers[0]?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);

    resolvers[1]?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);

    scheduler.trigger();
    expect(run).toHaveBeenCalledTimes(3);
    resolvers[2]?.();
    await scheduler.stop();
  });

  it("loggt Fehler eines Laufs und läuft weiter", async () => {
    const logger = silentLogger();
    const run = vi.fn(() => Promise.reject(new Error("DB weg")));
    const scheduler = startAlertsScheduler({
      config: { enabled: true, intervalMinutes: 5 },
      run,
      logger,
    });
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(run).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledWith(
      { event: "alerts.run_failed", errorClass: "Error" },
      expect.any(String),
    );
    await scheduler.stop();
  });

  it("stop() bricht den laufenden Lauf ab und wartet auf ihn", async () => {
    let signal: AbortSignal | undefined;
    let finished = false;
    const run = vi.fn((s: AbortSignal) => {
      signal = s;
      return new Promise<void>((resolve) => {
        s.addEventListener("abort", () => {
          finished = true;
          resolve();
        });
      });
    });
    const scheduler = startAlertsScheduler({
      config: { enabled: true, intervalMinutes: 60 },
      run,
      logger: silentLogger(),
    });
    scheduler.trigger();
    await scheduler.stop();
    expect(signal?.aborted).toBe(true);
    expect(finished).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
