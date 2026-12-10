import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { TmdbNotFoundError, TmdbUnavailableError, type TmdbWatchProviders } from "../tmdb/index.js";
import { createTmdbMock } from "./fixtures.test-utils.js";

// Ohne Datenbank: Die Angebote kommen direkt von TMDB und werden nur im Speicher gehalten.

const providers: TmdbWatchProviders = {
  region: "CH",
  link: "https://www.themoviedb.org/movie/603/watch?locale=CH",
  flatrate: [{ id: 8, name: "Netflix", logoPath: "/n.jpg" }],
  free: [],
  ads: [],
  rent: [{ id: 3, name: "Apple TV", logoPath: "/a.jpg" }],
  buy: [{ id: 3, name: "Apple TV", logoPath: "/a.jpg" }],
};

describe("GET /titles/:id/providers", () => {
  let app: FastifyInstance;
  let tmdb: ReturnType<typeof createTmdbMock>;

  beforeEach(() => {
    tmdb = createTmdbMock();
    app = buildApp({ tmdb });
  });

  afterEach(async () => {
    await app.close();
  });

  it("liefert die Angebote eines Films", async () => {
    tmdb.getWatchProviders.mockResolvedValue(providers);

    const response = await app.inject({ method: "GET", url: "/titles/movie-603/providers" });

    expect(response.statusCode).toBe(200);
    expect(tmdb.getWatchProviders).toHaveBeenCalledWith("movie", 603);
    expect(response.json()).toEqual(providers);
  });

  it("hält die Angebote je Titel im Speicher", async () => {
    tmdb.getWatchProviders.mockResolvedValue(providers);

    await app.inject({ method: "GET", url: "/titles/tv-1399/providers" });
    await app.inject({ method: "GET", url: "/titles/tv-1399/providers" });
    await app.inject({ method: "GET", url: "/titles/movie-603/providers" });

    expect(tmdb.getWatchProviders.mock.calls).toEqual([
      ["tv", 1399],
      ["movie", 603],
    ]);
  });

  it("antwortet mit 404 für Titel, die TMDB nicht kennt", async () => {
    tmdb.getWatchProviders.mockRejectedValue(new TmdbNotFoundError("weg"));

    const response = await app.inject({ method: "GET", url: "/titles/movie-999/providers" });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  it("antwortet mit 502, wenn TMDB nicht erreichbar ist, und versucht es später erneut", async () => {
    tmdb.getWatchProviders
      .mockRejectedValueOnce(new TmdbUnavailableError("weg"))
      .mockResolvedValueOnce(providers);

    const failed = await app.inject({ method: "GET", url: "/titles/movie-603/providers" });
    const retried = await app.inject({ method: "GET", url: "/titles/movie-603/providers" });

    expect(failed.statusCode).toBe(502);
    expect(failed.json()).toMatchObject({ error: { code: "TMDB_UNAVAILABLE" } });
    expect(retried.statusCode).toBe(200);
  });

  it.each(["person-1", "movie-0", "movie-2147483648"])("weist die ID %s ab", async (id) => {
    const response = await app.inject({ method: "GET", url: `/titles/${id}/providers` });

    expect(response.statusCode).toBe(400);
    expect(tmdb.getWatchProviders).not.toHaveBeenCalled();
  });
});
