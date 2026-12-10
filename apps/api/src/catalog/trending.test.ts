import type { PrismaClient } from "@myseries/db";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { TmdbUnavailableError, type TmdbSearchResult } from "../tmdb/index.js";
import { createTmdbMock } from "./fixtures.test-utils.js";
import {
  CatalogService,
  CatalogUpstreamError,
  TRENDING_CACHE_TTL_MS,
  TRENDING_LIMIT,
  TRENDING_RETRY_MS,
} from "./service.js";

// Ohne Datenbank: «Im Trend» kommt direkt von TMDB und wird nur im Speicher gehalten.

function movie(id: number, title = `Film ${id}`): TmdbSearchResult {
  return {
    mediaType: "movie",
    id,
    title,
    originalTitle: title,
    overview: null,
    posterPath: `/p${id}.jpg`,
    backdropPath: null,
    releaseDate: "2026-11-20",
    popularity: 10,
    voteAverage: 7,
  };
}

function show(id: number, name = `Serie ${id}`): TmdbSearchResult {
  return {
    mediaType: "tv",
    id,
    name,
    originalName: name,
    overview: "Worum es geht.",
    posterPath: null,
    backdropPath: null,
    firstAirDate: "2025-01-10",
    popularity: 10,
    voteAverage: 8,
  };
}

describe("GET /titles/trending", () => {
  let app: FastifyInstance;
  let tmdb: ReturnType<typeof createTmdbMock>;

  beforeEach(() => {
    tmdb = createTmdbMock();
    app = buildApp({ tmdb });
  });

  afterEach(async () => {
    await app.close();
  });

  it("liefert die Trends der Woche im Format der Suche", async () => {
    tmdb.getTrending.mockResolvedValue([show(1399, "Game of Thrones"), movie(603, "Matrix")]);

    const response = await app.inject({ method: "GET", url: "/titles/trending" });

    expect(response.statusCode).toBe(200);
    expect(tmdb.getTrending).toHaveBeenCalledWith("week");
    expect(response.json()).toEqual({
      results: [
        {
          id: "tv-1399",
          type: "tv",
          tmdbId: 1399,
          name: "Game of Thrones",
          posterPath: null,
          releaseDate: "2025-01-10",
          overview: "Worum es geht.",
        },
        {
          id: "movie-603",
          type: "movie",
          tmdbId: 603,
          name: "Matrix",
          posterPath: "/p603.jpg",
          releaseDate: "2026-11-20",
          overview: null,
        },
      ],
    });
  });

  it("fragt TMDB für weitere Aufrufe nicht erneut", async () => {
    tmdb.getTrending.mockResolvedValue([movie(1)]);

    await app.inject({ method: "GET", url: "/titles/trending" });
    const second = await app.inject({ method: "GET", url: "/titles/trending" });

    expect(second.statusCode).toBe(200);
    expect(tmdb.getTrending).toHaveBeenCalledTimes(1);
  });

  it("antwortet mit 502, wenn TMDB nicht erreichbar ist", async () => {
    tmdb.getTrending.mockRejectedValue(new TmdbUnavailableError("weg"));

    const response = await app.inject({ method: "GET", url: "/titles/trending" });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({ error: { code: "TMDB_UNAVAILABLE" } });
  });
});

describe("CatalogService.trending", () => {
  let tmdb: ReturnType<typeof createTmdbMock>;
  let now: number;
  let stale: string[];
  let service: CatalogService;

  beforeEach(() => {
    tmdb = createTmdbMock();
    now = Date.UTC(2026, 11, 10, 12);
    stale = [];
    service = new CatalogService({
      tmdb,
      prisma: {} as PrismaClient,
      now: () => new Date(now),
      onStale: ({ id }) => stale.push(id),
    });
  });

  it(`kürzt auf ${TRENDING_LIMIT} Titel`, async () => {
    tmdb.getTrending.mockResolvedValue(Array.from({ length: 25 }, (_, i) => movie(i + 1)));

    const items = await service.trending();

    expect(items).toHaveLength(TRENDING_LIMIT);
    expect(items[0]?.id).toBe("movie-1");
  });

  it("lädt nach Ablauf des Caches neu", async () => {
    tmdb.getTrending.mockResolvedValueOnce([movie(1)]).mockResolvedValueOnce([movie(2)]);

    expect((await service.trending())[0]?.id).toBe("movie-1");
    now += TRENDING_CACHE_TTL_MS - 1;
    expect((await service.trending())[0]?.id).toBe("movie-1");
    now += 1;
    expect((await service.trending())[0]?.id).toBe("movie-2");
    expect(tmdb.getTrending).toHaveBeenCalledTimes(2);
  });

  it("fragt TMDB bei gleichzeitigen Aufrufen nur einmal", async () => {
    tmdb.getTrending.mockResolvedValue([movie(1)]);

    const [a, b] = await Promise.all([service.trending(), service.trending()]);

    expect(a).toEqual(b);
    expect(tmdb.getTrending).toHaveBeenCalledTimes(1);
  });

  it("liefert bei TMDB-Ausfall den alten Stand und fragt erst später wieder", async () => {
    tmdb.getTrending
      .mockResolvedValueOnce([movie(1)])
      .mockRejectedValueOnce(new TmdbUnavailableError("weg"))
      .mockResolvedValueOnce([movie(3)]);

    await service.trending();
    now += TRENDING_CACHE_TTL_MS;
    expect((await service.trending())[0]?.id).toBe("movie-1");
    expect(stale).toEqual(["trending"]);

    now += TRENDING_RETRY_MS - 1;
    expect((await service.trending())[0]?.id).toBe("movie-1");
    expect(tmdb.getTrending).toHaveBeenCalledTimes(2);

    now += 1;
    expect((await service.trending())[0]?.id).toBe("movie-3");
  });

  it("wirft ohne Stand einen Upstream-Fehler und wartet vor dem nächsten Versuch", async () => {
    tmdb.getTrending
      .mockRejectedValueOnce(new TmdbUnavailableError("weg"))
      .mockResolvedValueOnce([movie(5)]);

    await expect(service.trending()).rejects.toBeInstanceOf(CatalogUpstreamError);
    await expect(service.trending()).rejects.toBeInstanceOf(CatalogUpstreamError);
    expect(tmdb.getTrending).toHaveBeenCalledTimes(1);

    now += TRENDING_RETRY_MS;
    expect((await service.trending())[0]?.id).toBe("movie-5");
  });

  it("reicht andere Fehler unverändert weiter", async () => {
    tmdb.getTrending.mockRejectedValueOnce(new TypeError("kaputt"));

    await expect(service.trending()).rejects.toBeInstanceOf(TypeError);
  });
});
