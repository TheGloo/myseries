import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseTrackerArgs, TrackerCliArgsError } from "./cli-args.js";
import { loadTrackerConfig, TRACKER_DEFAULTS } from "./config.js";
import { startTrackerScheduler } from "./scheduler.js";
import type { TrackerLogger } from "./run.js";

const HOUR = 60 * 60 * 1000;

function silentLogger(): TrackerLogger & { [K in keyof TrackerLogger]: ReturnType<typeof vi.fn> } {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

describe("loadTrackerConfig", () => {
  it("verwendet die Defaults ohne Variablen", () => {
    expect(loadTrackerConfig({})).toEqual({ config: TRACKER_DEFAULTS, invalid: [] });
    expect(TRACKER_DEFAULTS).toEqual({
      enabled: true,
      intervalHours: 6,
      concurrency: 2,
      delayMs: 250,
    });
  });

  it("liest gültige Werte", () => {
    expect(
      loadTrackerConfig({
        TRACKER_ENABLED: "false",
        TRACKER_INTERVAL_HOURS: "1.5",
        TRACKER_CONCURRENCY: "4",
        TRACKER_DELAY_MS: "0",
      }),
    ).toEqual({
      config: { enabled: false, intervalHours: 1.5, concurrency: 4, delayMs: 0 },
      invalid: [],
    });
  });

  it("fällt bei ungültigen Werten auf den Default zurück und meldet die Variable", () => {
    expect(
      loadTrackerConfig({
        TRACKER_ENABLED: "vielleicht",
        TRACKER_INTERVAL_HOURS: "0",
        TRACKER_CONCURRENCY: "2.5",
        TRACKER_DELAY_MS: "-1",
      }),
    ).toEqual({
      config: TRACKER_DEFAULTS,
      invalid: [
        "TRACKER_ENABLED",
        "TRACKER_INTERVAL_HOURS",
        "TRACKER_CONCURRENCY",
        "TRACKER_DELAY_MS",
      ],
    });
    // Mehr als setInterval erlaubt (rund 24,8 Tage).
    expect(loadTrackerConfig({ TRACKER_INTERVAL_HOURS: "1000" }).config.intervalHours).toBe(6);
    expect(loadTrackerConfig({ TRACKER_INTERVAL_HOURS: "abc" }).invalid).toEqual([
      "TRACKER_INTERVAL_HOURS",
    ]);
  });
});

describe("startTrackerScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("startet sofort und dann im Intervall aus der Umgebung", async () => {
    const { config } = loadTrackerConfig({ TRACKER_INTERVAL_HOURS: "2" });
    const run = vi.fn(() => Promise.resolve());
    const scheduler = startTrackerScheduler({ config, run, logger: silentLogger() });

    expect(scheduler.enabled).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2 * HOUR - 1);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4 * HOUR);
    expect(run).toHaveBeenCalledTimes(4);

    await scheduler.stop();
    await vi.advanceTimersByTimeAsync(10 * HOUR);
    expect(run).toHaveBeenCalledTimes(4);
  });

  it("verwendet 6 Stunden als Default", async () => {
    const { config } = loadTrackerConfig({});
    const run = vi.fn(() => Promise.resolve());
    const scheduler = startTrackerScheduler({ config, run, logger: silentLogger() });

    await vi.advanceTimersByTimeAsync(6 * HOUR - 1);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    await scheduler.stop();
  });

  it("ist mit TRACKER_ENABLED=false deaktiviert", async () => {
    const { config } = loadTrackerConfig({ TRACKER_ENABLED: "false", TRACKER_INTERVAL_HOURS: "1" });
    const run = vi.fn(() => Promise.resolve());
    const logger = silentLogger();
    const scheduler = startTrackerScheduler({ config, run, logger });

    await vi.advanceTimersByTimeAsync(48 * HOUR);
    expect(scheduler.enabled).toBe(false);
    expect(run).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(logger.info).toHaveBeenCalledWith({ event: "tracker.disabled" }, expect.any(String));
    await scheduler.stop();
  });

  it("lässt Ticks während eines laufenden Laufs aus und übersteht Fehler", async () => {
    const { config } = loadTrackerConfig({ TRACKER_INTERVAL_HOURS: "1" });
    const logger = silentLogger();
    let finish!: () => void;
    const run = vi
      .fn<(signal: AbortSignal) => Promise<unknown>>()
      .mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
      .mockImplementationOnce(() => Promise.reject(new Error("DB weg")))
      .mockImplementation(() => Promise.resolve());
    const scheduler = startTrackerScheduler({ config, run, logger });

    await vi.advanceTimersByTimeAsync(HOUR);
    expect(run).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith({ event: "tracker.overlap" }, expect.any(String));

    finish();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(run).toHaveBeenCalledTimes(2);
    expect(logger.error).toHaveBeenCalledWith(
      { event: "tracker.run_failed", errorClass: "Error" },
      expect.any(String),
    );

    await vi.advanceTimersByTimeAsync(HOUR);
    expect(run).toHaveBeenCalledTimes(3);
    await scheduler.stop();
  });

  it("bricht beim Stoppen den laufenden Lauf ab und wartet auf dessen Ende", async () => {
    const { config } = loadTrackerConfig({});
    let received: AbortSignal | undefined;
    let ended = false;
    const run = vi.fn(async (signal: AbortSignal) => {
      received = signal;
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
      ended = true;
    });
    const scheduler = startTrackerScheduler({ config, run, logger: silentLogger() });

    expect(received?.aborted).toBe(false);
    await scheduler.stop();
    expect(received?.aborted).toBe(true);
    expect(ended).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("parseTrackerArgs", () => {
  it("akzeptiert keine oder eine Titel-ID", () => {
    expect(parseTrackerArgs([])).toEqual({});
    expect(parseTrackerArgs(["--", "--title", "tv-1399"])).toEqual({ title: "tv-1399" });
    expect(parseTrackerArgs(["--title=movie-603"])).toEqual({ title: "movie-603" });
  });

  it("lehnt ungültige Argumente ab", () => {
    expect(() => parseTrackerArgs(["--title"])).toThrow(TrackerCliArgsError);
    expect(() => parseTrackerArgs(["--title", "film-1"])).toThrow(TrackerCliArgsError);
    expect(() => parseTrackerArgs(["--all"])).toThrow(TrackerCliArgsError);
  });
});
