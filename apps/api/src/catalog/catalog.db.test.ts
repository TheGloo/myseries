import { getPrisma, TitleType } from "@myseries/db";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { TmdbNotFoundError, TmdbUnavailableError } from "../tmdb/index.js";
import { createTmdbMock, episode, movie, season, tvShow } from "./fixtures.test-utils.js";

/**
 * Tests gegen die Test-DB (DATABASE_URL, migriert). In CI ist die DB Pflicht;
 * lokal werden die Tests übersprungen, wenn keine migrierte DB erreichbar ist.
 * Verwendet werden nur TMDB-IDs ab 990000001, die vor und nach jedem Test gelöscht werden.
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

const MOVIE_ID = 990000001;
const TV_ID = 990000002;
const MISSING_ID = 990000003;
const TEST_IDS = [MOVIE_ID, TV_ID, MISSING_ID];

const HOUR = 60 * 60 * 1000;

async function cleanup(): Promise<void> {
  await prisma.title.deleteMany({ where: { tmdbId: { in: TEST_IDS } } });
}

/** Setzt fetchedAt zurück, damit der Eintrag als veraltet gilt. */
async function ageTitle(type: TitleType, tmdbId: number, hours: number): Promise<Date> {
  const fetchedAt = new Date(Date.now() - hours * HOUR);
  await prisma.title.update({
    where: { type_tmdbId: { type, tmdbId } },
    data: { fetchedAt },
  });
  return fetchedAt;
}

describe.skipIf(!dbReady)("GET /titles/:id (mit Test-DB)", () => {
  let app: FastifyInstance;
  let tmdb: ReturnType<typeof createTmdbMock>;

  beforeEach(async () => {
    await cleanup();
    tmdb = createTmdbMock();
    app = buildApp({ tmdb, prisma, titleCacheTtlHours: 24 });
  });

  afterEach(async () => {
    await app.close();
    await cleanup();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("legt einen Film beim Erstabruf an", async () => {
    tmdb.getMovie.mockResolvedValue(movie(MOVIE_ID));

    const response = await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });

    expect(response.statusCode).toBe(200);
    expect(tmdb.getMovie).toHaveBeenCalledWith(MOVIE_ID);
    const body = response.json();
    const stored = await prisma.title.findUniqueOrThrow({
      where: { type_tmdbId: { type: TitleType.MOVIE, tmdbId: MOVIE_ID } },
    });
    expect(body).toEqual({
      id: stored.id,
      type: "movie",
      tmdbId: MOVIE_ID,
      name: "Matrix",
      originalName: "The Matrix",
      posterPath: "/matrix.jpg",
      backdropPath: "/matrix-bg.jpg",
      overview: "Neo erwacht.",
      genres: ["Action", "Science Fiction"],
      releaseDate: "1999-03-30",
      runtime: 136,
      status: "Released",
      fetchedAt: stored.fetchedAt.toISOString(),
    });
    expect(body).not.toHaveProperty("seasons");
  });

  it("legt eine Serie mit sortierten Staffeln und Episoden an", async () => {
    tmdb.getTv.mockResolvedValue(
      tvShow(TV_ID, [season(2, [2, 1]), season(0, [1]), season(1, [3, 1, 2])]),
    );

    const response = await app.inject({ method: "GET", url: `/titles/tv-${TV_ID}` });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({
      type: "tv",
      tmdbId: TV_ID,
      name: "Game of Thrones",
      releaseDate: "2011-04-17",
      runtime: null,
      genres: ["Drama"],
    });
    expect(typeof body.id).toBe("string");
    expect(body.seasons.map((s: { seasonNumber: number }) => s.seasonNumber)).toEqual([0, 1, 2]);
    expect(body.seasons[1].episodes.map((e: { episodeNumber: number }) => e.episodeNumber)).toEqual(
      [1, 2, 3],
    );
    expect(body.seasons[1]).toMatchObject({
      name: "Staffel 1",
      episodeCount: 3,
      airDate: "2011-04-17",
    });
    expect(body.seasons[1].episodes[0]).toEqual({
      episodeNumber: 1,
      name: "S1E1",
      overview: null,
      airDate: "2011-04-11",
      runtime: 55,
    });
    expect(await prisma.season.count({ where: { titleId: body.id } })).toBe(3);
    expect(await prisma.episode.count({ where: { season: { titleId: body.id } } })).toBe(6);
  });

  it("liefert innerhalb der TTL aus der DB ohne TMDB-Aufruf", async () => {
    tmdb.getMovie.mockResolvedValue(movie(MOVIE_ID));
    const first = await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });
    await ageTitle(TitleType.MOVIE, MOVIE_ID, 23);
    tmdb.getMovie.mockClear();

    const second = await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });

    expect(second.statusCode).toBe(200);
    expect(tmdb.getMovie).not.toHaveBeenCalled();
    expect(second.json().id).toBe(first.json().id);
    expect(second.json().name).toBe("Matrix");
  });

  it("aktualisiert nach Ablauf der TTL und löscht entfallene Staffeln und Episoden", async () => {
    tmdb.getTv.mockResolvedValue(tvShow(TV_ID, [season(1, [1, 2, 3]), season(2, [1, 2])]));
    const first = await app.inject({ method: "GET", url: `/titles/tv-${TV_ID}` });
    const oldFetchedAt = await ageTitle(TitleType.TV, TV_ID, 25);
    const firstSeason1 = await prisma.season.findUniqueOrThrow({
      where: { titleId_seasonNumber: { titleId: first.json().id, seasonNumber: 1 } },
    });

    tmdb.getTv.mockResolvedValue(
      tvShow(TV_ID, [season(1, [1, 2]), season(3, [1])], { name: "GoT", status: "Canceled" }),
    );
    const response = await app.inject({ method: "GET", url: `/titles/tv-${TV_ID}` });

    expect(response.statusCode).toBe(200);
    expect(tmdb.getTv).toHaveBeenCalledTimes(2);
    const body = response.json();
    expect(body.id).toBe(first.json().id);
    expect(body).toMatchObject({ name: "GoT", status: "Canceled" });
    expect(new Date(body.fetchedAt).getTime()).toBeGreaterThan(oldFetchedAt.getTime());
    expect(
      body.seasons.map((s: { seasonNumber: number; episodes: { episodeNumber: number }[] }) => [
        s.seasonNumber,
        s.episodes.map((e) => e.episodeNumber),
      ]),
    ).toEqual([
      [1, [1, 2]],
      [3, [1]],
    ]);

    const seasons = await prisma.season.findMany({
      where: { titleId: body.id },
      include: { episodes: true },
      orderBy: { seasonNumber: "asc" },
    });
    expect(seasons.map((s) => s.seasonNumber)).toEqual([1, 3]);
    // Bestehende Staffel wird aktualisiert, nicht neu angelegt.
    expect(seasons[0]?.id).toBe(firstSeason1.id);
    expect(seasons[0]?.episodes).toHaveLength(2);
    expect(await prisma.episode.count({ where: { season: { titleId: body.id } } })).toBe(3);
  });

  it("liefert bei TMDB-Ausfall den veralteten Eintrag", async () => {
    tmdb.getMovie.mockResolvedValue(movie(MOVIE_ID));
    const first = await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });
    const oldFetchedAt = await ageTitle(TitleType.MOVIE, MOVIE_ID, 48);
    tmdb.getMovie.mockRejectedValue(new TmdbUnavailableError("TMDB nicht erreichbar"));

    const response = await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });

    expect(response.statusCode).toBe(200);
    expect(tmdb.getMovie).toHaveBeenCalledTimes(2);
    expect(response.json()).toMatchObject({
      id: first.json().id,
      name: "Matrix",
      fetchedAt: oldFetchedAt.toISOString(),
    });
  });

  it("liefert 404, wenn TMDB den Titel nicht kennt, und legt nichts an", async () => {
    tmdb.getMovie.mockRejectedValue(new TmdbNotFoundError("nicht gefunden"));

    const response = await app.inject({ method: "GET", url: `/titles/movie-${MISSING_ID}` });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ statusCode: 404, error: "Not Found" });
    expect(await prisma.title.count({ where: { tmdbId: MISSING_ID } })).toBe(0);
  });

  it("liefert 502, wenn TMDB nicht erreichbar ist und kein Cache existiert", async () => {
    tmdb.getTv.mockRejectedValue(new TmdbUnavailableError("TMDB nicht erreichbar"));

    const response = await app.inject({ method: "GET", url: `/titles/tv-${MISSING_ID}` });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ statusCode: 502, error: "Bad Gateway" });
    expect(await prisma.title.count({ where: { tmdbId: MISSING_ID } })).toBe(0);
  });

  it("verwendet die konfigurierte TTL", async () => {
    await app.close();
    app = buildApp({ tmdb, prisma, titleCacheTtlHours: 1 });
    tmdb.getMovie.mockResolvedValue(movie(MOVIE_ID));
    await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });
    await ageTitle(TitleType.MOVIE, MOVIE_ID, 2);

    await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });

    expect(tmdb.getMovie).toHaveBeenCalledTimes(2);
  });

  describe("ContentEvents beim Sync", () => {
    const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

    async function events(tmdbId: number) {
      return prisma.contentEvent.findMany({
        where: { title: { tmdbId } },
        orderBy: { dedupeKey: "asc" },
      });
    }

    it("erzeugt bei Erstanlage keine Events", async () => {
      tmdb.getMovie.mockResolvedValue(movie(MOVIE_ID, { digitalReleaseDate: "1999-09-21" }));
      tmdb.getTv.mockResolvedValue(tvShow(TV_ID, [season(1, [1, 2])]));

      await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });
      await app.inject({ method: "GET", url: `/titles/tv-${TV_ID}` });

      expect(await events(MOVIE_ID)).toEqual([]);
      expect(await events(TV_ID)).toEqual([]);
      const stored = await prisma.title.findUniqueOrThrow({
        where: { type_tmdbId: { type: TitleType.MOVIE, tmdbId: MOVIE_ID } },
      });
      expect(stored.theatricalReleaseDate).toEqual(day("1999-06-17"));
      expect(stored.digitalReleaseDate).toEqual(day("1999-09-21"));
      expect(stored.lastCheckedAt).toEqual(stored.fetchedAt);
    });

    it("erzeugt nach Ablauf der TTL Events für Filmtermine", async () => {
      tmdb.getMovie.mockResolvedValue(movie(MOVIE_ID));
      await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });
      await ageTitle(TitleType.MOVIE, MOVIE_ID, 25);
      tmdb.getMovie.mockResolvedValue(
        movie(MOVIE_ID, { theatricalReleaseDate: "1999-06-24", digitalReleaseDate: "1999-11-30" }),
      );

      const response = await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });

      expect(response.statusCode).toBe(200);
      expect(await events(MOVIE_ID)).toEqual([
        expect.objectContaining({
          type: "RELEASE_DATE",
          releaseKind: "DIGITAL",
          eventDate: day("1999-11-30"),
          previousDate: null,
          seasonId: null,
          episodeId: null,
        }),
        expect.objectContaining({
          type: "DATE_CHANGED",
          releaseKind: "THEATRICAL",
          eventDate: day("1999-06-24"),
          previousDate: day("1999-06-17"),
        }),
      ]);
    });

    it("erzeugt nach Ablauf der TTL Events für Staffeln und Episoden mit Verknüpfung", async () => {
      tmdb.getTv.mockResolvedValue(tvShow(TV_ID, [season(1, [1, 2])]));
      await app.inject({ method: "GET", url: `/titles/tv-${TV_ID}` });
      await ageTitle(TitleType.TV, TV_ID, 25);
      tmdb.getTv.mockResolvedValue(
        tvShow(TV_ID, [
          season(1, [1, 2, 3], {
            episodes: [
              episode(1, 1),
              episode(1, 2, { airDate: "2011-05-01" }),
              episode(1, 3, { airDate: null }),
            ],
          }),
          season(2, [1], { airDate: "2012-04-01" }),
        ]),
      );

      await app.inject({ method: "GET", url: `/titles/tv-${TV_ID}` });

      expect(tmdb.getTv).toHaveBeenLastCalledWith(TV_ID, { knownSeasons: new Map([[1, 2]]) });
      const seasons = await prisma.season.findMany({
        where: { title: { tmdbId: TV_ID } },
        include: { episodes: true },
      });
      const season1 = seasons.find((s) => s.seasonNumber === 1);
      const season2 = seasons.find((s) => s.seasonNumber === 2);
      const episode2 = season1?.episodes.find((e) => e.episodeNumber === 2);
      const episode3 = season1?.episodes.find((e) => e.episodeNumber === 3);
      expect(await events(TV_ID)).toEqual([
        expect.objectContaining({
          type: "DATE_CHANGED",
          releaseKind: "EPISODE_AIR",
          seasonNumber: 1,
          episodeNumber: 2,
          seasonId: season1?.id,
          episodeId: episode2?.id,
          eventDate: day("2011-05-01"),
          previousDate: day("2011-04-12"),
        }),
        expect.objectContaining({
          type: "NEW_EPISODE",
          seasonNumber: 1,
          episodeNumber: 3,
          seasonId: season1?.id,
          episodeId: episode3?.id,
          eventDate: null,
        }),
        expect.objectContaining({
          type: "NEW_SEASON",
          releaseKind: "SEASON_AIR",
          seasonNumber: 2,
          episodeNumber: null,
          seasonId: season2?.id,
          episodeId: null,
          eventDate: day("2012-04-01"),
        }),
      ]);
    });

    it("erzeugt bei wiederholtem Sync keine Duplikate", async () => {
      tmdb.getMovie.mockResolvedValue(movie(MOVIE_ID));
      await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });
      tmdb.getMovie.mockResolvedValue(movie(MOVIE_ID, { digitalReleaseDate: "1999-11-30" }));

      await ageTitle(TitleType.MOVIE, MOVIE_ID, 25);
      await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });
      const afterFirst = await events(MOVIE_ID);
      // Gleiches Ereignis erneut erkannt: alter Stand ohne Termin, neuer Stand mit Termin.
      await prisma.title.update({
        where: { type_tmdbId: { type: TitleType.MOVIE, tmdbId: MOVIE_ID } },
        data: { digitalReleaseDate: null },
      });
      await ageTitle(TitleType.MOVIE, MOVIE_ID, 25);
      await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });
      // Unveränderter Stand.
      await ageTitle(TitleType.MOVIE, MOVIE_ID, 25);
      await app.inject({ method: "GET", url: `/titles/movie-${MOVIE_ID}` });

      expect(tmdb.getMovie).toHaveBeenCalledTimes(4);
      expect(afterFirst).toHaveLength(1);
      expect(await events(MOVIE_ID)).toEqual(afterFirst);
    });

    it("behält Episoden von Staffeln, deren Details nicht geladen wurden", async () => {
      tmdb.getTv.mockResolvedValue(tvShow(TV_ID, [season(1, [1, 2]), season(2, [1])]));
      await app.inject({ method: "GET", url: `/titles/tv-${TV_ID}` });
      await ageTitle(TitleType.TV, TV_ID, 25);
      tmdb.getTv.mockResolvedValue(
        tvShow(TV_ID, [season(1, [], { episodeCount: 2, episodesLoaded: false }), season(2, [1])]),
      );

      const response = await app.inject({ method: "GET", url: `/titles/tv-${TV_ID}` });

      expect(
        response.json().seasons.map((s: { episodes: unknown[] }) => s.episodes.length) as number[],
      ).toEqual([2, 1]);
      expect(await events(TV_ID)).toEqual([]);
    });
  });
});
