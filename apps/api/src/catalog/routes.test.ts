import type { FastifyInstance, InjectOptions } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { TmdbAuthError, TmdbUnavailableError } from "../tmdb/index.js";
import { createTmdbMock } from "./fixtures.test-utils.js";
import { parseTitleId } from "./ids.js";
import { SEARCH_RATE_LIMIT_MAX } from "./routes.js";

// Diese Tests brauchen keine Datenbank: Suche wird nicht persistiert, und
// ungültige Parameter werden vor dem Handler per JSON-Schema abgewiesen.

describe("GET /titles/search", () => {
  let app: FastifyInstance;
  let tmdb: ReturnType<typeof createTmdbMock>;

  beforeEach(() => {
    tmdb = createTmdbMock();
    app = buildApp({ tmdb });
  });

  afterEach(async () => {
    await app.close();
  });

  it("liefert Filme und Serien direkt aus TMDB", async () => {
    tmdb.searchMulti.mockResolvedValue({
      page: 2,
      totalPages: 3,
      totalResults: 42,
      results: [
        {
          mediaType: "movie",
          id: 603,
          title: "Matrix",
          originalTitle: "The Matrix",
          overview: "Neo erwacht.",
          posterPath: "/matrix.jpg",
          backdropPath: null,
          releaseDate: "1999-03-30",
          popularity: 80,
          voteAverage: 8.2,
        },
        {
          mediaType: "tv",
          id: 1399,
          name: "Game of Thrones",
          originalName: "Game of Thrones",
          overview: null,
          posterPath: null,
          backdropPath: null,
          firstAirDate: "2011-04-17",
          popularity: 300,
          voteAverage: 8.4,
        },
      ],
    });

    const response = await app.inject({ method: "GET", url: "/titles/search?q=matrix&page=2" });

    expect(response.statusCode).toBe(200);
    expect(tmdb.searchMulti).toHaveBeenCalledWith("matrix", 2);
    expect(response.json()).toEqual({
      page: 2,
      totalPages: 3,
      results: [
        {
          id: "movie-603",
          type: "movie",
          tmdbId: 603,
          name: "Matrix",
          posterPath: "/matrix.jpg",
          releaseDate: "1999-03-30",
          overview: "Neo erwacht.",
        },
        {
          id: "tv-1399",
          type: "tv",
          tmdbId: 1399,
          name: "Game of Thrones",
          posterPath: null,
          releaseDate: "2011-04-17",
          overview: null,
        },
      ],
    });
  });

  it("verwendet page=1 als Default und begrenzt totalPages auf 500", async () => {
    tmdb.searchMulti.mockResolvedValue({
      page: 1,
      totalPages: 900,
      totalResults: 18000,
      results: [],
    });

    const response = await app.inject({ method: "GET", url: "/titles/search?q=a" });

    expect(response.statusCode).toBe(200);
    expect(tmdb.searchMulti).toHaveBeenCalledWith("a", 1);
    expect(response.json()).toEqual({ page: 1, totalPages: 500, results: [] });
  });

  it.each([
    ["ohne q", "/titles/search"],
    ["mit leerem q", "/titles/search?q="],
    ["mit q nur aus Leerzeichen", "/titles/search?q=%20%20"],
    ["mit q über 100 Zeichen", `/titles/search?q=${"a".repeat(101)}`],
    ["mit page=0", "/titles/search?q=matrix&page=0"],
    ["mit page=501", "/titles/search?q=matrix&page=501"],
    ["mit page=abc", "/titles/search?q=matrix&page=abc"],
    ["mit page=1.5", "/titles/search?q=matrix&page=1.5"],
  ])("liefert 400 %s", async (_name, url) => {
    const response = await app.inject({ method: "GET", url });

    expect(response.statusCode).toBe(400);
    expect(tmdb.searchMulti).not.toHaveBeenCalled();
  });

  it("akzeptiert q mit genau 100 Zeichen und page=500", async () => {
    tmdb.searchMulti.mockResolvedValue({
      page: 500,
      totalPages: 500,
      totalResults: 0,
      results: [],
    });
    const q = "a".repeat(100);

    const response = await app.inject({ method: "GET", url: `/titles/search?q=${q}&page=500` });

    expect(response.statusCode).toBe(200);
    expect(tmdb.searchMulti).toHaveBeenCalledWith(q, 500);
  });

  it.each([
    ["nicht erreichbar", new TmdbUnavailableError("TMDB nicht erreichbar")],
    ["mit Auth-Fehler", new TmdbAuthError("ungültiger Key")],
  ])("liefert 502, wenn TMDB %s ist", async (_name, error) => {
    tmdb.searchMulti.mockRejectedValue(error);

    const response = await app.inject({ method: "GET", url: "/titles/search?q=matrix" });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({
      error: { code: "TMDB_UNAVAILABLE", message: "TMDB ist nicht erreichbar" },
    });
  });
});

describe("GET /titles/search (Rate-Limit)", () => {
  let app: FastifyInstance | undefined;
  let tmdb: ReturnType<typeof createTmdbMock>;

  const RATE_LIMITED_BODY = {
    error: {
      code: "RATE_LIMITED",
      message: "Zu viele Anfragen. Bitte versuche es später erneut.",
    },
  };

  beforeEach(() => {
    tmdb = createTmdbMock();
    tmdb.searchMulti.mockResolvedValue({ page: 1, totalPages: 1, totalResults: 0, results: [] });
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  function search(instance: FastifyInstance, options: Partial<InjectOptions> = {}) {
    return instance.inject({ method: "GET", url: "/titles/search?q=matrix", ...options });
  }

  /** Schöpft das Limit für eine IP aus; alle Anfragen bis zum Limit liefern 200. */
  async function exhaust(instance: FastifyInstance, options: Partial<InjectOptions> = {}) {
    for (let i = 0; i < SEARCH_RATE_LIMIT_MAX; i++) {
      const response = await search(instance, options);
      expect(response.statusCode).toBe(200);
    }
  }

  it("liefert bis zum Limit 200 und danach 429 im einheitlichen Fehlerformat", async () => {
    app = buildApp({ tmdb });

    await exhaust(app);
    const response = await search(app);

    expect(response.statusCode).toBe(429);
    expect(response.json()).toEqual(RATE_LIMITED_BODY);
    // Abgewiesene Anfragen erreichen TMDB nicht.
    expect(tmdb.searchMulti).toHaveBeenCalledTimes(SEARCH_RATE_LIMIT_MAX);
  });

  it("zählt pro IP", async () => {
    app = buildApp({ tmdb });

    await exhaust(app, { remoteAddress: "203.0.113.1" });
    expect((await search(app, { remoteAddress: "203.0.113.1" })).statusCode).toBe(429);

    expect((await search(app, { remoteAddress: "203.0.113.2" })).statusCode).toBe(200);
  });

  it("lässt andere Routen unberührt", async () => {
    app = buildApp({ tmdb });

    await exhaust(app);
    expect((await search(app)).statusCode).toBe(429);

    expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    // Validierungsfehler statt 429: GET /titles/:id hat kein Limit (Abweisung vor DB/TMDB).
    expect((await app.inject({ method: "GET", url: "/titles/movie-0" })).statusCode).toBe(400);
  });

  it("ignoriert X-Forwarded-For ohne trustProxy", async () => {
    app = buildApp({ tmdb });

    for (let i = 0; i < SEARCH_RATE_LIMIT_MAX; i++) {
      const response = await search(app, { headers: { "x-forwarded-for": `198.51.100.${i}` } });
      expect(response.statusCode).toBe(200);
    }
    const response = await search(app, { headers: { "x-forwarded-for": "198.51.100.250" } });

    expect(response.statusCode).toBe(429);
  });

  it("verwendet mit trustProxy die Client-IP aus X-Forwarded-For", async () => {
    // Wie in Produktion: Browser → Vercel (Rewrite) → Railway-Edge → API, also 2 Hops.
    app = buildApp({ tmdb, config: { trustProxy: 2 } });
    const viaProxy = (client: string) => ({
      remoteAddress: "10.0.0.1",
      headers: { "x-forwarded-for": `${client}, 192.0.2.10` },
    });

    await exhaust(app, viaProxy("203.0.113.1"));
    expect((await search(app, viaProxy("203.0.113.1"))).statusCode).toBe(429);

    expect((await search(app, viaProxy("203.0.113.2"))).statusCode).toBe(200);
  });

  describe("mit PROXY_SECRET (x-myseries-client-ip)", () => {
    const PROXY_SECRET = "p".repeat(64);
    // Alle Anfragen kommen vom selben Proxy; nur der Header unterscheidet die Clients.
    const viaWebProxy = (client: string, secret = PROXY_SECRET) => ({
      remoteAddress: "10.0.0.1",
      headers: {
        "x-forwarded-for": "192.0.2.10",
        "x-myseries-client-ip": client,
        "x-myseries-proxy-secret": secret,
      },
    });

    it("gibt zwei Client-IPs mit gültigem Secret getrennte Kontingente", async () => {
      app = buildApp({ tmdb, config: { trustProxy: 2, proxySecret: PROXY_SECRET } });

      await exhaust(app, viaWebProxy("203.0.113.1"));
      expect((await search(app, viaWebProxy("203.0.113.1"))).statusCode).toBe(429);

      expect((await search(app, viaWebProxy("203.0.113.2"))).statusCode).toBe(200);
      expect((await search(app, viaWebProxy("2001:db8::1"))).statusCode).toBe(200);
    });

    it("ignoriert x-myseries-client-ip mit falschem Secret", async () => {
      app = buildApp({ tmdb, config: { trustProxy: 2, proxySecret: PROXY_SECRET } });

      for (let i = 0; i < SEARCH_RATE_LIMIT_MAX; i++) {
        const response = await search(app, viaWebProxy(`198.51.100.${i}`, "falsch"));
        expect(response.statusCode).toBe(200);
      }
      expect((await search(app, viaWebProxy("198.51.100.250", "falsch"))).statusCode).toBe(429);
    });

    it("ignoriert x-myseries-client-ip ohne konfiguriertes PROXY_SECRET", async () => {
      app = buildApp({ tmdb, config: { trustProxy: 2 } });

      for (let i = 0; i < SEARCH_RATE_LIMIT_MAX; i++) {
        expect((await search(app, viaWebProxy(`198.51.100.${i}`))).statusCode).toBe(200);
      }
      expect((await search(app, viaWebProxy("198.51.100.250"))).statusCode).toBe(429);
    });
  });
});

describe("GET /titles/:id (Validierung)", () => {
  let app: FastifyInstance;
  let tmdb: ReturnType<typeof createTmdbMock>;

  beforeEach(() => {
    tmdb = createTmdbMock();
    app = buildApp({ tmdb });
  });

  afterEach(async () => {
    await app.close();
  });

  it.each([
    "foo-1",
    "movie-0",
    "movie-abc",
    "movie-01",
    "tv-",
    "tv-1-2",
    "MOVIE-1",
    "movie-12345678901",
    "movie-2147483648",
  ])("liefert 400 für id=%s", async (id) => {
    const response = await app.inject({ method: "GET", url: `/titles/${id}` });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: expect.any(String) as unknown } });
    expect(tmdb.getMovie).not.toHaveBeenCalled();
    expect(tmdb.getTv).not.toHaveBeenCalled();
  });
});

describe("buildApp ohne TmdbClient", () => {
  it("registriert keine Katalog-Routen", async () => {
    const app = buildApp();
    const response = await app.inject({ method: "GET", url: "/titles/search?q=matrix" });
    await app.close();

    expect(response.statusCode).toBe(404);
  });
});

describe("parseTitleId", () => {
  it("zerlegt gültige IDs", () => {
    expect(parseTitleId("movie-603")).toEqual({ type: "movie", tmdbId: 603 });
    expect(parseTitleId("tv-1399")).toEqual({ type: "tv", tmdbId: 1399 });
  });

  it("weist ungültige IDs und IDs ausserhalb von INTEGER ab", () => {
    expect(parseTitleId("person-1")).toBeNull();
    expect(parseTitleId("movie-0")).toBeNull();
    expect(parseTitleId("movie-2147483648")).toBeNull();
    expect(parseTitleId("movie-2147483647")).toEqual({ type: "movie", tmdbId: 2147483647 });
  });
});
