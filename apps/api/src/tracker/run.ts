import { TitleType, type ContentEventType, type PrismaClient } from "@myseries/db";
import { formatTitleId, type PublicTitleId } from "../catalog/ids.js";
import type { CatalogSyncResult } from "../catalog/service.js";
import { TmdbError } from "../tmdb/index.js";
import { TRACKER_DEFAULTS } from "./config.js";
import type { RunLock } from "./lock.js";

/** Minimaler Logger (kompatibel mit pino). */
export interface TrackerLogger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

/** Liefert die öffentlichen IDs (`movie-603`, `tv-1399`) der zu prüfenden Titel. */
export type TrackedTitleSource = () => Promise<string[]>;

/** Synchronisiert einen Titel mit TMDB (in der App: CatalogService.syncTitle). */
export type TitleSync = (id: string) => Promise<Pick<CatalogSyncResult, "events">>;

export interface RunTrackerOptions {
  /** Titelquelle (getTrackedTitleIds), Standard: watchlistTitlesSource. */
  source: TrackedTitleSource;
  sync: TitleSync;
  /** Verhindert parallele Läufe (Postgres Advisory Lock). */
  lock: RunLock;
  logger: TrackerLogger;
  /** Gleichzeitig synchronisierte Titel, Default 2. */
  concurrency?: number;
  /** Pause pro Worker nach jedem Titel in ms, Default 250. */
  delayMs?: number;
  /** Bricht den Lauf nach den laufenden Titeln ab (z. B. SIGTERM). */
  signal?: AbortSignal;
  /** Entfernt Secrets aus Fehlermeldungen (zusätzlich zur Redaktion im TMDB-Client). */
  redact?: (text: string) => string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface TrackerRunSummary {
  status: "completed" | "aborted";
  startedAt: string;
  durationMs: number;
  /** Anzahl Titel der Quelle. */
  total: number;
  /** Geprüfte Titel (erfolgreich oder fehlgeschlagen). */
  checked: number;
  /** Erfolgreich mit TMDB abgeglichene und gespeicherte Titel. */
  updated: number;
  failed: number;
  /** Neu gespeicherte ContentEvents je Typ. */
  events: Partial<Record<ContentEventType, number>>;
}

export type TrackerRunResult = { status: "skipped" } | TrackerRunSummary;

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Ein Tracker-Lauf: holt die Titel aus der Quelle und synchronisiert sie mit
 * begrenzter Parallelität. Retry/Backoff bei 429/5xx übernimmt der
 * TMDB-Client; scheitert ein Titel endgültig, wird er gezählt und der Lauf
 * geht weiter. Hält ein anderer Prozess den Lock, wird der Lauf übersprungen.
 * Wirft nur bei Gesamtabbruch (z. B. Quelle oder DB nicht erreichbar).
 */
export async function runTracker(options: RunTrackerOptions): Promise<TrackerRunResult> {
  const { logger } = options;
  const outcome = await options.lock.run(() => runLocked(options));
  if (!outcome.acquired) {
    logger.info(
      { event: "tracker.skipped" },
      "Tracker-Lauf übersprungen: ein anderer Lauf ist aktiv",
    );
    return { status: "skipped" };
  }
  return outcome.value;
}

async function runLocked(options: RunTrackerOptions): Promise<TrackerRunSummary> {
  const { logger, signal } = options;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const redact = options.redact ?? ((text: string) => text);
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? TRACKER_DEFAULTS.concurrency));
  const delayMs = Math.max(0, options.delayMs ?? TRACKER_DEFAULTS.delayMs);

  const start = now();
  const startedAt = new Date(start).toISOString();
  logger.info(
    { event: "tracker.start", startedAt, concurrency, delayMs },
    "Tracker-Lauf gestartet",
  );

  const ids = [...new Set(await options.source())];
  const summary: TrackerRunSummary = {
    status: "completed",
    startedAt,
    durationMs: 0,
    total: ids.length,
    checked: 0,
    updated: 0,
    failed: 0,
    events: {},
  };

  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < ids.length && !signal?.aborted) {
      const id = ids[next++] as string;
      try {
        const result = await options.sync(id);
        summary.updated++;
        for (const [type, count] of Object.entries(result.events) as [ContentEventType, number][]) {
          summary.events[type] = (summary.events[type] ?? 0) + count;
        }
      } catch (error) {
        summary.failed++;
        logger.warn(
          {
            event: "tracker.title_failed",
            titleId: id,
            errorClass: error instanceof Error ? error.name : typeof error,
            status: error instanceof TmdbError ? error.status : undefined,
            reason: redact(error instanceof Error ? error.message : String(error)),
          },
          "Tracker: Titel konnte nicht synchronisiert werden",
        );
      }
      summary.checked++;
      if (delayMs > 0 && next < ids.length && !signal?.aborted) {
        await sleep(delayMs);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));

  summary.status = signal?.aborted ? "aborted" : "completed";
  summary.durationMs = Math.max(0, now() - start);
  logger.info(
    { event: "tracker.summary", ...summary },
    summary.status === "aborted" ? "Tracker-Lauf abgebrochen" : "Tracker-Lauf abgeschlossen",
  );
  return summary;
}

/**
 * Standardquelle (getTrackedTitleIds): alle Titel mit mindestens einem
 * Watchlist-Eintrag, am längsten nicht geprüfte zuerst. Eine einzige Abfrage
 * auf `Title` mit EXISTS-Subquery auf `WatchlistItem`: jeder Titel erscheint
 * genau einmal, auch wenn er in mehreren Watchlists steht.
 */
export function watchlistTitlesSource(prisma: PrismaClient): TrackedTitleSource {
  return async () => {
    const titles = await prisma.title.findMany({
      where: { watchlistItems: { some: {} } },
      select: { type: true, tmdbId: true },
      orderBy: [{ lastCheckedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }],
    });
    return titles.map((title): PublicTitleId =>
      formatTitleId(title.type === TitleType.MOVIE ? "movie" : "tv", title.tmdbId),
    );
  };
}

/** Ersetzt Vorkommen der Secrets (z. B. TMDB_API_KEY) und `api_key`-Parameter. */
export function createRedactor(secrets: (string | undefined)[]): (text: string) => string {
  const values = secrets.filter((s): s is string => typeof s === "string" && s.length > 0);
  return (text) => {
    let result = text.replace(/(api_key=)[^&\s"']+/gi, "$1[redacted]");
    for (const value of values) {
      result = result.split(value).join("[redacted]");
    }
    return result;
  };
}
