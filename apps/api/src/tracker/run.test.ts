import { Writable } from "node:stream";
import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";
import { parseTitleId } from "../catalog/ids.js";
import { HttpTmdbClient, type TmdbClient } from "../tmdb/index.js";
import { createInMemoryLock, type RunLock } from "./lock.js";
import { createRedactor, runTracker, type TitleSync, type TrackerLogger } from "./run.js";

const API_KEY = "tracker-test-key-0123456789";

const movieResponse = (id: number) => ({
  id,
  title: `Film ${id}`,
  original_title: `Film ${id}`,
  overview: null,
  poster_path: null,
  backdrop_path: null,
  release_date: "2020-01-01",
  runtime: 100,
  status: "Released",
  imdb_id: null,
  genres: [],
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function status(code: number, headers: Record<string, string> = {}): Response {
  return new Response("{}", { status: code, headers });
}

/** fetch, das nie antwortet und erst beim Abbruch (Timeout des Clients) ablehnt. */
function hanging(init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => {
      reject(new DOMException("This operation was aborted", "AbortError"));
    });
  });
}

/**
 * Gemocktes TMDB per fetch (echter HttpTmdbClient mit Retry/Backoff):
 * movie-1 ok, movie-2 404, movie-3 500, movie-4 Timeout, movie-5 immer 429
 * mit Retry-After, movie-6 erst 429 mit Retry-After, dann ok.
 */
function setupTmdb() {
  const attempts = new Map<number, number>();
  const fetchMock = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const id = Number(url.pathname.split("/").pop());
    const n = (attempts.get(id) ?? 0) + 1;
    attempts.set(id, n);
    switch (id) {
      case 2:
        return Promise.resolve(status(404));
      case 3:
        return Promise.resolve(status(503));
      case 4:
        return hanging(init);
      case 5:
        return Promise.resolve(status(429, { "retry-after": "2" }));
      case 6:
        return Promise.resolve(
          n === 1 ? status(429, { "retry-after": "1" }) : json(movieResponse(id)),
        );
      default:
        return Promise.resolve(json(movieResponse(id)));
    }
  });
  const sleep = vi.fn((_ms: number) => Promise.resolve());
  const client = new HttpTmdbClient({
    apiKey: API_KEY,
    fetch: fetchMock as unknown as typeof fetch,
    sleep,
    timeoutMs: 20,
    maxAttempts: 3,
  });
  return { client, fetchMock, sleep, attempts };
}

/** Minimaler Sync ohne DB: ruft TMDB ab wie CatalogService.syncTitle. */
function tmdbSync(client: TmdbClient): TitleSync {
  return async (id) => {
    const parsed = parseTitleId(id);
    if (!parsed) {
      throw new Error(`Ungültige ID ${id}`);
    }
    if (parsed.type === "movie") {
      await client.getMovie(parsed.tmdbId);
    } else {
      await client.getTv(parsed.tmdbId);
    }
    return { events: {} };
  };
}

function captureLogger() {
  const entries: { level: string; obj: Record<string, unknown>; msg: string }[] = [];
  const logger: TrackerLogger = {
    info: (obj, msg) => entries.push({ level: "info", obj: obj as Record<string, unknown>, msg }),
    warn: (obj, msg) => entries.push({ level: "warn", obj: obj as Record<string, unknown>, msg }),
    error: (obj, msg) => entries.push({ level: "error", obj: obj as Record<string, unknown>, msg }),
  };
  return { logger, entries };
}

const source = (ids: string[]) => () => Promise.resolve(ids);
const noSleep = () => Promise.resolve();

describe("runTracker", () => {
  it("bricht bei Fehlern einzelner Titel (404, 5xx, Timeout, 429) nicht ab und zählt sie", async () => {
    const tmdb = setupTmdb();
    const { logger, entries } = captureLogger();
    const ids = ["movie-1", "movie-2", "movie-3", "movie-4", "movie-5", "movie-6", "movie-7"];

    const result = await runTracker({
      source: source(ids),
      sync: tmdbSync(tmdb.client),
      lock: createInMemoryLock(),
      logger,
      concurrency: 2,
      delayMs: 0,
    });

    expect(result).toMatchObject({
      status: "completed",
      total: 7,
      checked: 7,
      updated: 3,
      failed: 4,
      events: {},
    });
    // Retry kommt aus dem Client: 5xx, Timeout und 429 je 3 Versuche, 404 nur einer.
    expect(tmdb.attempts.get(2)).toBe(1);
    expect(tmdb.attempts.get(3)).toBe(3);
    expect(tmdb.attempts.get(4)).toBe(3);
    expect(tmdb.attempts.get(5)).toBe(3);
    expect(tmdb.attempts.get(6)).toBe(2);
    // Retry-After wird beachtet (Sekunden -> ms).
    expect(tmdb.sleep).toHaveBeenCalledWith(2000);
    expect(tmdb.sleep).toHaveBeenCalledWith(1000);

    const failures = entries.filter((e) => e.obj.event === "tracker.title_failed");
    expect(failures.map((e) => [e.level, e.obj.titleId, e.obj.errorClass]).sort()).toEqual([
      ["warn", "movie-2", "TmdbNotFoundError"],
      ["warn", "movie-3", "TmdbUnavailableError"],
      ["warn", "movie-4", "TmdbUnavailableError"],
      ["warn", "movie-5", "TmdbUnavailableError"],
    ]);
    expect(failures.find((e) => e.obj.titleId === "movie-5")?.obj.status).toBe(429);
  });

  it("hält die Parallelität ein und pausiert zwischen den Titeln", async () => {
    let active = 0;
    let maxActive = 0;
    const sync: TitleSync = async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active--;
      return { events: {} };
    };
    const sleep = vi.fn((_ms: number) => Promise.resolve());

    const result = await runTracker({
      source: source(["movie-1", "movie-2", "movie-3", "movie-4", "movie-5"]),
      sync,
      lock: createInMemoryLock(),
      logger: captureLogger().logger,
      concurrency: 2,
      delayMs: 250,
      sleep,
    });

    expect(result).toMatchObject({ checked: 5, updated: 5, failed: 0 });
    expect(maxActive).toBe(2);
    expect(sleep).toHaveBeenCalled();
    expect(sleep.mock.calls.every(([ms]) => ms === 250)).toBe(true);
  });

  it("summiert Events je Typ und loggt eine strukturierte Zusammenfassung", async () => {
    const { logger, entries } = captureLogger();
    const events: Record<string, Awaited<ReturnType<TitleSync>>["events"]> = {
      "tv-1": { NEW_EPISODE: 2, NEW_SEASON: 1 },
      "tv-2": { NEW_EPISODE: 1 },
      "movie-3": {},
    };
    let clock = 1_000;

    const result = await runTracker({
      source: source(["tv-1", "tv-2", "movie-3", "tv-1"]),
      sync: (id) => Promise.resolve({ events: events[id] ?? {} }),
      lock: createInMemoryLock(),
      logger,
      delayMs: 0,
      now: () => (clock += 500),
    });

    expect(result).toEqual({
      status: "completed",
      startedAt: new Date(1_500).toISOString(),
      durationMs: 500,
      total: 3,
      checked: 3,
      updated: 3,
      failed: 0,
      events: { NEW_EPISODE: 3, NEW_SEASON: 1 },
    });
    const summary = entries.find((e) => e.obj.event === "tracker.summary");
    expect(summary).toMatchObject({ level: "info", obj: { ...result } });
    expect(entries.some((e) => e.obj.event === "tracker.start")).toBe(true);
  });

  it("überspringt den Lauf, wenn der Lock belegt ist", async () => {
    const { logger, entries } = captureLogger();
    const lock: RunLock = { run: () => Promise.resolve({ acquired: false }) };
    const sync = vi.fn<TitleSync>();
    const getIds = vi.fn(source(["movie-1"]));

    const result = await runTracker({ source: getIds, sync, lock, logger });

    expect(result).toEqual({ status: "skipped" });
    expect(getIds).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    expect(entries.map((e) => e.obj.event)).toEqual(["tracker.skipped"]);
  });

  it("überspringt einen zweiten parallelen Lauf im selben Prozess", async () => {
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => (release = resolve));
    const lock = createInMemoryLock();
    const logger = captureLogger().logger;
    const first = runTracker({
      source: source(["movie-1"]),
      sync: async () => {
        await blocked;
        return { events: {} };
      },
      lock,
      logger,
    });

    const second = await runTracker({ source: source(["movie-1"]), sync: vi.fn(), lock, logger });
    release();

    expect(second).toEqual({ status: "skipped" });
    expect(await first).toMatchObject({ status: "completed", updated: 1 });
  });

  it("stoppt nach dem laufenden Titel, wenn das Signal ausgelöst wird", async () => {
    const controller = new AbortController();
    const sync = vi.fn<TitleSync>(() => {
      controller.abort();
      return Promise.resolve({ events: {} });
    });

    const result = await runTracker({
      source: source(["movie-1", "movie-2", "movie-3"]),
      sync,
      lock: createInMemoryLock(),
      logger: captureLogger().logger,
      concurrency: 1,
      signal: controller.signal,
      sleep: noSleep,
    });

    expect(sync).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "aborted", total: 3, checked: 1 });
  });

  it("wirft bei Gesamtabbruch (Quelle nicht erreichbar)", async () => {
    await expect(
      runTracker({
        source: () => Promise.reject(new Error("DB weg")),
        sync: vi.fn(),
        lock: createInMemoryLock(),
        logger: captureLogger().logger,
      }),
    ).rejects.toThrow("DB weg");
  });

  it("schreibt den API-Key nie ins Log", async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const logger = pino({ level: "trace" }, stream);
    const attempts = new Map<number, number>();
    // Netzwerkfehler, deren Meldung die URL samt Key enthält, plus 5xx.
    const fetchMock = vi.fn((input: string | URL | Request) => {
      const url = new URL(String(input));
      const id = Number(url.pathname.split("/").pop());
      attempts.set(id, (attempts.get(id) ?? 0) + 1);
      if (id === 1) {
        return Promise.reject(new TypeError(`fetch failed: ${url.toString()}`));
      }
      return Promise.resolve(status(500));
    });
    const client = new HttpTmdbClient({
      apiKey: API_KEY,
      fetch: fetchMock as unknown as typeof fetch,
      sleep: noSleep,
    });
    // Sync, der selbst einen Fehler mit Key wirft (z. B. aus fremdem Code).
    const sync: TitleSync = async (id) => {
      if (id === "movie-3") {
        throw new Error(`kaputt: https://api.themoviedb.org/3/movie/3?api_key=${API_KEY}`);
      }
      return tmdbSync(client)(id);
    };

    const result = await runTracker({
      source: source(["movie-1", "movie-2", "movie-3"]),
      sync,
      lock: createInMemoryLock(),
      logger,
      delayMs: 0,
      redact: createRedactor([API_KEY]),
    });

    expect(result).toMatchObject({ failed: 3 });
    const output = lines.join("");
    expect(output).toContain("tracker.title_failed");
    expect(output).toContain("tracker.summary");
    expect(output).not.toContain(API_KEY);
    expect(output).not.toMatch(/api_key=(?!\[redacted\])/);
  });
});

describe("createRedactor", () => {
  it("ersetzt Secrets und api_key-Parameter", () => {
    const redact = createRedactor(["geheim", undefined, ""]);
    expect(redact("a geheim b ?api_key=xyz&x=1")).toBe("a [redacted] b ?api_key=[redacted]&x=1");
  });
});
