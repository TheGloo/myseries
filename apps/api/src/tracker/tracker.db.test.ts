import { getPrisma, TitleType } from "@myseries/db";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CatalogService } from "../catalog/service.js";
import { createTmdbMock, episode, movie, season, tvShow } from "../catalog/fixtures.test-utils.js";
import { TmdbNotFoundError, TmdbUnavailableError } from "../tmdb/index.js";
import { createAdvisoryLock } from "./lock.js";
import { runTracker, watchlistTitlesSource, type TrackerLogger } from "./run.js";

/**
 * Tests gegen die Test-DB (DATABASE_URL, migriert). In CI ist die DB Pflicht;
 * lokal werden die Tests übersprungen, wenn keine migrierte DB erreichbar ist.
 * Verwendet werden nur TMDB-IDs ab 990000101, die vor und nach jedem Test gelöscht werden.
 */
const prisma = getPrisma();

async function isDatabaseReady(): Promise<boolean> {
  if (!process.env.DATABASE_URL) {
    return false;
  }
  const timeout = new Promise<false>((resolve) => setTimeout(() => resolve(false), 5_000).unref());
  const probe = prisma.title
    .count({ where: { tmdbId: -1 } })
    .then(() => true)
    .catch(() => false);
  return Promise.race([probe, timeout]);
}

const dbReady = await isDatabaseReady();
if (!dbReady && process.env.CI) {
  throw new Error("Test-DB nicht erreichbar oder nicht migriert (DATABASE_URL prüfen)");
}

const MOVIE_ID = 990000101;
const TV_ID = 990000102;
const MISSING_ID = 990000103;
const DOWN_ID = 990000104;
const OTHER_ID = 990000105;
const TEST_IDS = [MOVIE_ID, TV_ID, MISSING_ID, DOWN_ID, OTHER_ID];

/** Eigener Lock-Schlüssel, damit parallele Testdateien sich nicht in die Quere kommen. */
const TEST_LOCK_KEY = 990_000_100n;

/** Präfix der Test-User; Löschen kaskadiert auf Watchlists und Einträge. */
const TEST_USER_PREFIX = "tracker-test-";

async function cleanup(): Promise<void> {
  await prisma.user.deleteMany({ where: { username: { startsWith: TEST_USER_PREFIX } } });
  await prisma.title.deleteMany({ where: { tmdbId: { in: TEST_IDS } } });
}

/** Legt einen Test-User mit einer Watchlist an, die die angegebenen Filme enthält. */
async function createWatchlist(name: string, movieIds: number[]): Promise<void> {
  const username = `${TEST_USER_PREFIX}${name}`;
  const titles = await prisma.title.findMany({
    where: { type: TitleType.MOVIE, tmdbId: { in: movieIds } },
    select: { id: true },
  });
  expect(titles).toHaveLength(movieIds.length);
  await prisma.user.create({
    data: {
      email: `${username}@example.com`,
      username,
      displayName: username,
      passwordHash: "!",
      watchlists: {
        create: {
          name: "Meine Watchlist",
          isDefault: true,
          items: { create: titles.map((title) => ({ titleId: title.id })) },
        },
      },
    },
  });
}

function silentLogger(): TrackerLogger {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

describe.skipIf(!dbReady)("Tracker-Lauf (mit Test-DB)", () => {
  let tmdb: ReturnType<typeof createTmdbMock>;
  let catalog: CatalogService;

  beforeEach(async () => {
    await cleanup();
    tmdb = createTmdbMock();
    catalog = new CatalogService({ tmdb, prisma });
  });

  afterEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  function run(ids: string[], lock = createAdvisoryLock(prisma, { key: TEST_LOCK_KEY })) {
    return runTracker({
      source: () => Promise.resolve(ids),
      sync: (id) => catalog.syncTitle(id),
      lock,
      logger: silentLogger(),
      concurrency: 2,
      delayMs: 0,
    });
  }

  it("verarbeitet übrige Titel bei Fehlern, zählt sie und setzt lastCheckedAt", async () => {
    tmdb.getMovie.mockImplementation((id) => {
      if (id === MISSING_ID) {
        return Promise.reject(new TmdbNotFoundError("nicht gefunden", 404));
      }
      if (id === DOWN_ID) {
        return Promise.reject(new TmdbUnavailableError("Status 503 (nach 3 Versuchen)", 503));
      }
      return Promise.resolve(movie(id));
    });
    tmdb.getTv.mockResolvedValue(tvShow(TV_ID, [season(1, [1, 2])]));

    const result = await run([
      `movie-${MISSING_ID}`,
      `movie-${DOWN_ID}`,
      `movie-${MOVIE_ID}`,
      `tv-${TV_ID}`,
    ]);

    expect(result).toMatchObject({ status: "completed", checked: 4, updated: 2, failed: 2 });
    const stored = await prisma.title.findMany({
      where: { tmdbId: { in: TEST_IDS } },
      orderBy: { tmdbId: "asc" },
    });
    expect(stored.map((t) => t.tmdbId)).toEqual([MOVIE_ID, TV_ID]);
    expect(stored.every((t) => t.lastCheckedAt !== null)).toBe(true);
  });

  it("erzeugt bei wiederholtem Lauf keine Duplikat-Events", async () => {
    tmdb.getTv.mockResolvedValue(tvShow(TV_ID, [season(1, [1, 2])]));
    await catalog.syncTitle(`tv-${TV_ID}`);
    tmdb.getTv.mockResolvedValue(
      tvShow(TV_ID, [
        season(1, [1, 2, 3], {
          episodes: [episode(1, 1), episode(1, 2), episode(1, 3, { airDate: "2011-05-01" })],
        }),
        season(2, [1], { airDate: "2030-01-01" }),
      ]),
    );

    const first = await run([`tv-${TV_ID}`]);
    const second = await run([`tv-${TV_ID}`]);

    expect(first).toMatchObject({ updated: 1, events: { NEW_EPISODE: 1, NEW_SEASON: 1 } });
    expect(second).toMatchObject({ updated: 1, failed: 0, events: {} });
    const title = await prisma.title.findUniqueOrThrow({
      where: { type_tmdbId: { type: TitleType.TV, tmdbId: TV_ID } },
      include: { contentEvents: true },
    });
    expect(title.contentEvents.map((e) => e.dedupeKey).sort()).toEqual([
      "episode:1:3:new",
      "season:2:new",
    ]);
  });

  it("überspringt einen zweiten parallelen Lauf per Advisory Lock", async () => {
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => (release = resolve));
    let started!: () => void;
    const syncStarted = new Promise<void>((resolve) => (started = resolve));
    tmdb.getMovie.mockImplementation(async (id) => {
      started();
      await blocked;
      return movie(id);
    });

    // Zwei unabhängige Lock-Instanzen wie in zwei Prozessen (Worker und Skript).
    const first = run([`movie-${MOVIE_ID}`]);
    await syncStarted;
    const second = await run([`movie-${OTHER_ID}`]);
    release();

    expect(second).toEqual({ status: "skipped" });
    expect(await first).toMatchObject({ status: "completed", updated: 1 });
    expect(tmdb.getMovie).toHaveBeenCalledTimes(1);

    // Nach dem Lauf ist der Lock wieder frei.
    tmdb.getMovie.mockImplementation((id) => Promise.resolve(movie(id)));
    expect(await run([`movie-${OTHER_ID}`])).toMatchObject({ status: "completed", updated: 1 });
  });

  it("Standardquelle liefert nur Titel in Watchlists, je genau einmal, ungeprüfte zuerst", async () => {
    tmdb.getMovie.mockImplementation((id) => Promise.resolve(movie(id)));
    await catalog.syncTitle(`movie-${MOVIE_ID}`);
    await catalog.syncTitle(`movie-${OTHER_ID}`);
    await catalog.syncTitle(`movie-${DOWN_ID}`); // ohne Watchlist-Eintrag
    await prisma.title.update({
      where: { type_tmdbId: { type: TitleType.MOVIE, tmdbId: OTHER_ID } },
      data: { lastCheckedAt: null },
    });
    // MOVIE_ID steht in zwei Watchlists, OTHER_ID in einer.
    await createWatchlist("a", [MOVIE_ID, OTHER_ID]);
    await createWatchlist("b", [MOVIE_ID]);

    const ids = await watchlistTitlesSource(prisma)();

    const ours = ids.filter((id) => TEST_IDS.some((n) => id.endsWith(`-${n}`)));
    expect(ours).toEqual([`movie-${OTHER_ID}`, `movie-${MOVIE_ID}`]);
  });

  it("prüft im Lauf mit Standardquelle nur Watchlist-Titel, jeden genau einmal", async () => {
    tmdb.getMovie.mockImplementation((id) => Promise.resolve(movie(id)));
    await catalog.syncTitle(`movie-${MOVIE_ID}`);
    await catalog.syncTitle(`movie-${OTHER_ID}`); // ohne Watchlist-Eintrag
    await createWatchlist("a", [MOVIE_ID]);
    await createWatchlist("b", [MOVIE_ID]);
    tmdb.getMovie.mockClear();

    // Nur Titel dieses Tests, damit andere Daten der Test-DB den Lauf nicht beeinflussen.
    const source = watchlistTitlesSource(prisma);
    const result = await runTracker({
      source: async () =>
        (await source()).filter((id) => TEST_IDS.some((n) => id.endsWith(`-${n}`))),
      sync: (id) => catalog.syncTitle(id),
      lock: createAdvisoryLock(prisma, { key: TEST_LOCK_KEY }),
      logger: silentLogger(),
      delayMs: 0,
    });

    expect(result).toMatchObject({ status: "completed", total: 1, checked: 1, updated: 1 });
    expect(tmdb.getMovie).toHaveBeenCalledTimes(1);
    expect(tmdb.getMovie.mock.calls[0]?.[0]).toBe(MOVIE_ID);
  });
});
