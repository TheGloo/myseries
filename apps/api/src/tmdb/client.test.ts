import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTmdbClientFromEnv, HttpTmdbClient, type TmdbClientOptions } from "./client.js";
import { TmdbAuthError, TmdbError, TmdbNotFoundError, TmdbUnavailableError } from "./errors.js";
import { ConcurrencyLimiter } from "./limiter.js";

const API_KEY = "super-geheimer-tmdb-key-123";

type FetchArgs = [input: string | URL | Request, init?: RequestInit];

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

function status(code: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ status_message: "x" }), { status: code, headers });
}

function setup(
  handler: (url: URL, init?: RequestInit) => Response | Promise<Response>,
  options: Partial<TmdbClientOptions> = {},
) {
  const fetchMock = vi.fn((input: FetchArgs[0], init?: FetchArgs[1]) =>
    Promise.resolve(handler(new URL(String(input)), init)),
  );
  const sleep = vi.fn((_ms: number) => Promise.resolve());
  const client = new HttpTmdbClient({
    apiKey: API_KEY,
    fetch: fetchMock as unknown as typeof fetch,
    sleep,
    ...options,
  });
  const urls = () => fetchMock.mock.calls.map(([input]) => new URL(String(input)));
  return { client, fetchMock, sleep, urls };
}

async function catchError(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error("Promise wurde nicht abgelehnt");
}

const movieResponse = {
  id: 603,
  title: "Matrix",
  original_title: "The Matrix",
  overview: "Ein Hacker …",
  poster_path: "/p.jpg",
  backdrop_path: null,
  release_date: "1999-03-30",
  runtime: 136,
  status: "Released",
  imdb_id: "tt0133093",
  genres: [{ id: 28, name: "Action" }],
};

function tvResponse(seasonCount: number) {
  return {
    id: 1399,
    name: "Serie",
    original_name: "Series",
    overview: "",
    poster_path: "/tv.jpg",
    first_air_date: "2011-04-17",
    last_air_date: "2019-05-19",
    status: "Ended",
    in_production: false,
    number_of_seasons: seasonCount,
    number_of_episodes: seasonCount * 2,
    genres: [],
    next_episode_to_air: null,
    seasons: Array.from({ length: seasonCount }, (_, i) => ({
      id: 1000 + i + 1,
      season_number: i + 1,
      name: `Staffel ${i + 1}`,
      episode_count: 2,
      air_date: "",
    })),
  };
}

function seasonDetails(n: number) {
  return {
    id: 1000 + n,
    season_number: n,
    name: `Staffel ${n}`,
    air_date: "2011-04-17",
    episodes: [1, 2].map((e) => ({
      id: n * 100 + e,
      season_number: n,
      episode_number: e,
      name: `Folge ${e}`,
      air_date: "2011-04-17",
      runtime: 50,
      still_path: null,
    })),
  };
}

/** Simuliert TMDB für /tv/{id} inkl. append_to_response=season/N. */
function tvHandler(seasonCount: number) {
  return (url: URL) => {
    const append = url.searchParams.get("append_to_response");
    const body: Record<string, unknown> = { ...tvResponse(seasonCount) };
    for (const item of append ? append.split(",") : []) {
      body[item] = seasonDetails(Number(item.split("/")[1]));
    }
    return json(body);
  };
}

describe("HttpTmdbClient", () => {
  describe("Erfolg", () => {
    it("lädt einen Film, mappt auf das DTO und setzt Sprache und Key", async () => {
      const { client, urls } = setup(() => json(movieResponse));

      const movie = await client.getMovie(603);

      expect(movie).toEqual({
        id: 603,
        title: "Matrix",
        originalTitle: "The Matrix",
        overview: "Ein Hacker …",
        posterPath: "/p.jpg",
        backdropPath: null,
        releaseDate: "1999-03-30",
        runtime: 136,
        status: "Released",
        imdbId: "tt0133093",
        genres: [{ id: 28, name: "Action" }],
        theatricalReleaseDate: null,
        digitalReleaseDate: null,
      });
      const [url] = urls();
      expect(url?.origin + url!.pathname).toBe("https://api.themoviedb.org/3/movie/603");
      expect(url?.searchParams.get("language")).toBe("de-DE");
      expect(url?.searchParams.get("api_key")).toBe(API_KEY);
      expect(url?.searchParams.get("append_to_response")).toBe("release_dates");
    });

    it("verwendet die konfigurierte Sprache", async () => {
      const { client, urls } = setup(() => json(movieResponse), { language: "en-US" });

      await client.getMovie(603);

      expect(urls()[0]?.searchParams.get("language")).toBe("en-US");
    });

    it("sendet ein v4-Token als Bearer-Header statt im Query-String", async () => {
      const token = "eyJhbGciOiJIUzI1NiJ9.payload.signatur";
      const { client, fetchMock, urls } = setup(() => json(movieResponse), { apiKey: token });

      await client.getMovie(603);

      const init = fetchMock.mock.calls[0]?.[1];
      expect((init?.headers as Record<string, string>).authorization).toBe(`Bearer ${token}`);
      expect(urls()[0]?.searchParams.has("api_key")).toBe(false);
    });
  });

  describe("getMovie: Kino- und Digitaltermine", () => {
    function withReleases(results: unknown[]) {
      return json({ ...movieResponse, release_dates: { results } });
    }
    const entry = (type: number, date: string) => ({
      type,
      release_date: `${date}T00:00:00.000Z`,
      certification: "",
    });

    it("nimmt Kinostart (Typ 3) und digital (Typ 4) aus der Default-Region CH", async () => {
      const { client } = setup(() =>
        withReleases([
          {
            iso_3166_1: "US",
            release_dates: [entry(3, "1999-03-31"), entry(4, "1999-09-21")],
          },
          {
            iso_3166_1: "CH",
            release_dates: [entry(2, "1999-06-01"), entry(3, "1999-06-17"), entry(4, "1999-11-30")],
          },
        ]),
      );

      const movie = await client.getMovie(603);

      expect(movie.theatricalReleaseDate).toBe("1999-06-17");
      expect(movie.digitalReleaseDate).toBe("1999-11-30");
    });

    it("fällt bei fehlendem Typ 3 auf Typ 2 und bei fehlender Region auf DE, dann US zurück", async () => {
      const { client } = setup(() =>
        withReleases([
          { iso_3166_1: "US", release_dates: [entry(4, "1999-09-21")] },
          { iso_3166_1: "DE", release_dates: [entry(2, "1999-06-10"), entry(2, "1999-06-03")] },
        ]),
      );

      const movie = await client.getMovie(603);

      expect(movie.theatricalReleaseDate).toBe("1999-06-03");
      expect(movie.digitalReleaseDate).toBe("1999-09-21");
    });

    it("verwendet die konfigurierte Region", async () => {
      const { client } = setup(
        () =>
          withReleases([
            { iso_3166_1: "AT", release_dates: [entry(3, "1999-06-18")] },
            { iso_3166_1: "CH", release_dates: [entry(3, "1999-06-17")] },
          ]),
        { region: "AT" },
      );

      expect((await client.getMovie(603)).theatricalReleaseDate).toBe("1999-06-18");
    });
  });

  describe("searchMulti", () => {
    it("filtert Personen-Treffer heraus und mappt Filme und Serien", async () => {
      const { client, urls } = setup(() =>
        json({
          page: 2,
          total_pages: 3,
          total_results: 45,
          results: [
            { media_type: "movie", id: 1, title: "Film", release_date: "" },
            { media_type: "person", id: 2, name: "Schauspielerin", known_for: [] },
            { media_type: "tv", id: 3, name: "Serie", first_air_date: "2020-01-01" },
          ],
        }),
      );

      const result = await client.searchMulti("  matrix ", 2);

      expect(result.page).toBe(2);
      expect(result.totalPages).toBe(3);
      expect(result.totalResults).toBe(45);
      expect(result.results.map((r) => [r.mediaType, r.id])).toEqual([
        ["movie", 1],
        ["tv", 3],
      ]);
      expect(result.results[0]).toMatchObject({ title: "Film", releaseDate: null });
      expect(result.results[1]).toMatchObject({ name: "Serie", firstAirDate: "2020-01-01" });
      const url = urls()[0];
      expect(url?.pathname).toBe("/3/search/multi");
      expect(url?.searchParams.get("query")).toBe("matrix");
      expect(url?.searchParams.get("page")).toBe("2");
    });

    it("fragt bei leerer Suche TMDB nicht an", async () => {
      const { client, fetchMock } = setup(() => json({}));

      await expect(client.searchMulti("   ")).resolves.toMatchObject({ results: [] });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("lehnt ungültige Seiten ab", async () => {
      const { client } = setup(() => json({}));

      await expect(client.searchMulti("x", 0)).rejects.toBeInstanceOf(TmdbError);
      await expect(client.searchMulti("x", 501)).rejects.toBeInstanceOf(TmdbError);
    });
  });

  describe("getTrending", () => {
    it("lädt die Trends der Woche und verwirft Personen", async () => {
      const { client, urls } = setup(() =>
        json({
          page: 1,
          total_pages: 500,
          total_results: 10000,
          results: [
            { media_type: "tv", id: 3, name: "Serie", first_air_date: "2024-01-01" },
            { media_type: "person", id: 2, name: "Schauspieler" },
            { media_type: "movie", id: 1, title: "Film", release_date: "2024-05-01" },
          ],
        }),
      );

      const results = await client.getTrending();

      expect(results.map((r) => [r.mediaType, r.id])).toEqual([
        ["tv", 3],
        ["movie", 1],
      ]);
      expect(urls()[0]?.pathname).toBe("/3/trending/all/week");
      expect(urls()[0]?.searchParams.get("language")).toBe("de-DE");
    });

    it("fragt auf Wunsch die Trends des Tages ab", async () => {
      const { client, urls } = setup(() =>
        json({ page: 1, total_pages: 1, total_results: 0, results: [] }),
      );

      await expect(client.getTrending("day")).resolves.toEqual([]);
      expect(urls()[0]?.pathname).toBe("/3/trending/all/day");
    });
  });

  describe("getWatchProviders", () => {
    it("liefert die Angebote der Region sortiert und ohne Duplikate", async () => {
      const { client, urls } = setup(() =>
        json({
          id: 1399,
          results: {
            DE: {
              link: "https://example.org/de",
              flatrate: [{ provider_id: 9, provider_name: "X" }],
            },
            CH: {
              link: "https://www.themoviedb.org/tv/1399/watch?locale=CH",
              flatrate: [
                {
                  provider_id: 2,
                  provider_name: "Sky",
                  logo_path: "/sky.jpg",
                  display_priority: 5,
                },
                {
                  provider_id: 8,
                  provider_name: "Netflix",
                  logo_path: "/n.jpg",
                  display_priority: 1,
                },
                {
                  provider_id: 8,
                  provider_name: "Netflix",
                  logo_path: "/n.jpg",
                  display_priority: 3,
                },
                { provider_id: 7, provider_name: "" },
              ],
              buy: [{ provider_id: 3, provider_name: "Apple TV", logo_path: null }],
            },
          },
        }),
      );

      const providers = await client.getWatchProviders("tv", 1399);

      expect(urls()[0]?.pathname).toBe("/3/tv/1399/watch/providers");
      expect(providers).toEqual({
        region: "CH",
        link: "https://www.themoviedb.org/tv/1399/watch?locale=CH",
        flatrate: [
          { id: 8, name: "Netflix", logoPath: "/n.jpg" },
          { id: 2, name: "Sky", logoPath: "/sky.jpg" },
        ],
        free: [],
        ads: [],
        rent: [],
        buy: [{ id: 3, name: "Apple TV", logoPath: null }],
      });
    });

    it("liefert leere Listen, wenn die Region fehlt", async () => {
      const { client, urls } = setup(() => json({ id: 603, results: {} }));

      await expect(client.getWatchProviders("movie", 603)).resolves.toEqual({
        region: "CH",
        link: null,
        flatrate: [],
        free: [],
        ads: [],
        rent: [],
        buy: [],
      });
      expect(urls()[0]?.pathname).toBe("/3/movie/603/watch/providers");
    });
  });

  describe("getTv", () => {
    it("lädt Staffeln und Episoden in einem Block bei <= 20 Staffeln", async () => {
      const { client, urls } = setup(tvHandler(3));

      const tv = await client.getTv(1399);

      expect(urls()).toHaveLength(2);
      expect(urls()[1]?.searchParams.get("append_to_response")).toBe("season/1,season/2,season/3");
      expect(tv.seasons).toHaveLength(3);
      expect(tv.seasons[0]).toMatchObject({ seasonNumber: 1, episodeCount: 2 });
      expect(tv.seasons[0]?.episodes[1]).toMatchObject({
        seasonNumber: 1,
        episodeNumber: 2,
        name: "Folge 2",
        stillPath: null,
      });
      expect(tv).toMatchObject({ name: "Serie", overview: null, inProduction: false });
    });

    it("teilt mehr als 20 Staffeln in Blöcke zu max. 20 auf", async () => {
      const { client, urls } = setup(tvHandler(45));

      const tv = await client.getTv(1399);

      const appendBlocks = urls()
        .map((url) => url.searchParams.get("append_to_response"))
        .filter((value): value is string => value !== null)
        .map((value) => value.split(","));
      expect(appendBlocks.map((block) => block.length)).toEqual([20, 20, 5]);
      expect(appendBlocks[0]?.[0]).toBe("season/1");
      expect(appendBlocks[1]?.[0]).toBe("season/21");
      expect(appendBlocks[2]?.at(-1)).toBe("season/45");
      expect(tv.seasons.map((s) => s.seasonNumber)).toEqual(
        Array.from({ length: 45 }, (_, i) => i + 1),
      );
      expect(tv.seasons.every((s) => s.episodes.length === 2)).toBe(true);
    });

    it("lädt mit bekanntem Stand nur neue, geänderte und die letzte Staffel", async () => {
      const { client, urls } = setup(tvHandler(5));

      const tv = await client.getTv(1399, {
        // Staffel 1, 2 unverändert (2 Episoden), Staffel 3 geändert, 4 neu, 5 ist die letzte.
        knownSeasons: new Map([
          [1, 2],
          [2, 2],
          [3, 1],
          [5, 2],
        ]),
      });

      expect(urls()[1]?.searchParams.get("append_to_response")).toBe("season/3,season/4,season/5");
      expect(tv.seasons.map((s) => [s.seasonNumber, s.episodesLoaded, s.episodes.length])).toEqual([
        [1, false, 0],
        [2, false, 0],
        [3, true, 2],
        [4, true, 2],
        [5, true, 2],
      ]);
      expect(tv.seasons[0]?.episodeCount).toBe(2);
    });

    it("lädt mit bekanntem Stand auch die laufende Staffel (nächste Episode)", async () => {
      const handler = tvHandler(3);
      const { client, urls } = setup((url) => {
        if (url.searchParams.has("append_to_response")) {
          return handler(url);
        }
        return json({
          ...tvResponse(3),
          next_episode_to_air: { id: 9, season_number: 2, episode_number: 3 },
        });
      });

      await client.getTv(1399, {
        knownSeasons: new Map([
          [1, 2],
          [2, 2],
          [3, 2],
        ]),
      });

      expect(urls()[1]?.searchParams.get("append_to_response")).toBe("season/2,season/3");
    });

    it("übernimmt eine unpassende Staffel ohne Episoden, statt die Serie abzubrechen", async () => {
      const onInvalidSeason = vi.fn();
      const { client } = setup(
        (url) => {
          const append = url.searchParams.get("append_to_response");
          const body: Record<string, unknown> = { ...tvResponse(2) };
          // Staffel 0 («Specials») mit einer Episode ohne gültige Episodennummer.
          (body.seasons as unknown[]).unshift({ id: 1000, season_number: 0, episode_count: 3 });
          for (const item of append ? append.split(",") : []) {
            const n = Number(item.split("/")[1]);
            const details = seasonDetails(n);
            body[item] =
              n === 0
                ? { ...details, episodes: [{ ...details.episodes[0], episode_number: "x" }] }
                : details;
          }
          return json(body);
        },
        { onInvalidSeason },
      );

      const tv = await client.getTv(1399);

      expect(tv.seasons.map((s) => [s.seasonNumber, s.episodesLoaded, s.episodes.length])).toEqual([
        [0, false, 0],
        [1, true, 2],
        [2, true, 2],
      ]);
      expect(tv.seasons[0]?.episodeCount).toBe(3);
      expect(onInvalidSeason).toHaveBeenCalledWith({
        path: "/tv/1399/season/0",
        issues: ["episodes.0.episode_number: invalid_type (expected number)"],
      });
    });

    it("lädt Episoden auch, wenn die Staffeldetails keine numerische id haben", async () => {
      const onInvalidSeason = vi.fn();
      const { client } = setup(
        (url) => {
          const append = url.searchParams.get("append_to_response");
          const body: Record<string, unknown> = { ...tvResponse(2) };
          for (const item of append ? append.split(",") : []) {
            const n = Number(item.split("/")[1]);
            const { id: _id, ...details } = seasonDetails(n);
            // Staffel 1 ganz ohne id, Staffel 2 mit id als Text.
            body[item] = n === 1 ? details : { ...details, id: "5256c8c219c2956ff604858a" };
          }
          return json(body);
        },
        { onInvalidSeason },
      );

      const tv = await client.getTv(1399);

      expect(onInvalidSeason).not.toHaveBeenCalled();
      expect(
        tv.seasons.map((s) => [s.seasonNumber, s.id, s.episodesLoaded, s.episodes.length]),
      ).toEqual([
        [1, null, true, 2],
        [2, null, true, 2],
      ]);
    });

    it("nennt bei unpassender Serien-Antwort die Feldpfade ohne Werte", async () => {
      const { client } = setup(() => json({ ...tvResponse(1), name: 42 }));

      const error = await catchError(client.getTv(1399));

      expect(error).toBeInstanceOf(TmdbError);
      expect(error.message).toBe(
        "Unerwartete Antwort von TMDB für /tv/1399 (name: invalid_type (expected string))",
      );
    });

    it("macht bei einer Serie ohne Staffeln keinen weiteren Request", async () => {
      const { client, urls } = setup(tvHandler(0));

      const tv = await client.getTv(1399);

      expect(urls()).toHaveLength(1);
      expect(tv.seasons).toEqual([]);
    });
  });

  describe("Fehler", () => {
    it("wirft TmdbNotFoundError bei 404 ohne Retry", async () => {
      const { client, fetchMock } = setup(() => status(404));

      const error = await catchError(client.getMovie(1));

      expect(error).toBeInstanceOf(TmdbNotFoundError);
      expect((error as TmdbNotFoundError).status).toBe(404);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("wirft TmdbAuthError bei 401 ohne Retry", async () => {
      const { client, fetchMock } = setup(() => status(401));

      const error = await catchError(client.getMovie(1));

      expect(error).toBeInstanceOf(TmdbAuthError);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("wirft TmdbError bei unerwartetem 4xx ohne Retry", async () => {
      const { client, fetchMock } = setup(() => status(400));

      const error = await catchError(client.getMovie(1));

      expect(error).toBeInstanceOf(TmdbError);
      expect(error).not.toBeInstanceOf(TmdbUnavailableError);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("wirft TmdbError bei unerwartetem Antwortformat", async () => {
      const { client } = setup(() => json({ id: "kein-film" }));

      await expect(client.getMovie(1)).rejects.toThrowError(/Unerwartete Antwort/);
    });

    it("lehnt ungültige IDs ohne Request ab", async () => {
      const { client, fetchMock } = setup(() => json(movieResponse));

      await expect(client.getMovie(0)).rejects.toBeInstanceOf(TmdbError);
      await expect(client.getTv(1.5)).rejects.toBeInstanceOf(TmdbError);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("Retry", () => {
    it("wiederholt bei 429 und wartet gemäss Retry-After (Sekunden)", async () => {
      const responses = [status(429, { "retry-after": "2" }), json(movieResponse)];
      const { client, fetchMock, sleep } = setup(() => responses.shift()!);

      const movie = await client.getMovie(603);

      expect(movie.id).toBe(603);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(sleep).toHaveBeenCalledTimes(1);
      expect(sleep).toHaveBeenCalledWith(2000);
    });

    it("versteht Retry-After als HTTP-Datum", async () => {
      const now = Date.parse("2026-12-09T10:00:00Z");
      const responses = [
        status(429, { "retry-after": "Wed, 09 Dec 2026 10:00:05 GMT" }),
        json(movieResponse),
      ];
      const { client, sleep } = setup(() => responses.shift()!, { now: () => now });

      await client.getMovie(603);

      expect(sleep).toHaveBeenCalledWith(5000);
    });

    it("nutzt exponentiellen Backoff bei 5xx ohne Retry-After", async () => {
      const responses = [status(503), status(502), json(movieResponse)];
      const { client, sleep } = setup(() => responses.shift()!);

      await client.getMovie(603);

      expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([500, 1000]);
    });

    it("bricht nach max. 3 Versuchen mit TmdbUnavailableError ab", async () => {
      const { client, fetchMock, sleep } = setup(() => status(500));

      const error = await catchError(client.getMovie(603));

      expect(error).toBeInstanceOf(TmdbUnavailableError);
      expect(error.message).toMatch(/Status 500.*nach 3 Versuchen/);
      expect((error as TmdbUnavailableError).status).toBe(500);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(sleep).toHaveBeenCalledTimes(2);
    });

    it("wiederholt bei Netzwerkfehlern", async () => {
      let calls = 0;
      const { client } = setup(() => {
        calls += 1;
        if (calls === 1) {
          throw new TypeError("fetch failed");
        }
        return json(movieResponse);
      });

      await expect(client.getMovie(603)).resolves.toMatchObject({ id: 603 });
      expect(calls).toBe(2);
    });
  });

  describe("Timeout", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** fetch, das nie antwortet und erst beim Abbruch über das Signal ablehnt. */
    function hangingFetch(_url: URL, init?: RequestInit): Promise<Response> {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("This operation was aborted", "AbortError"));
        });
      });
    }

    it("bricht einen Versuch nach 10 s ab und meldet TmdbUnavailableError", async () => {
      const { client, fetchMock } = setup(hangingFetch);

      const promise = catchError(client.getMovie(603));
      await vi.advanceTimersByTimeAsync(9_999);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(3 * 10_000);
      const error = await promise;

      expect(error).toBeInstanceOf(TmdbUnavailableError);
      expect(error.message).toMatch(/Timeout nach 10000 ms/);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("gelingt, wenn ein späterer Versuch rechtzeitig antwortet", async () => {
      let calls = 0;
      const { client } = setup((url, init) => {
        calls += 1;
        return calls === 1 ? hangingFetch(url, init) : json(movieResponse);
      });

      const promise = client.getMovie(603);
      await vi.advanceTimersByTimeAsync(10_000);

      await expect(promise).resolves.toMatchObject({ id: 603 });
    });
  });

  describe("Concurrency", () => {
    it("führt höchstens 10 Requests gleichzeitig aus", async () => {
      let active = 0;
      let maxActive = 0;
      const { client } = setup(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return json(movieResponse);
      });

      await Promise.all(Array.from({ length: 25 }, () => client.getMovie(603)));

      expect(maxActive).toBe(10);
    });

    it("ConcurrencyLimiter lehnt ungültige Limits ab", () => {
      expect(() => new ConcurrencyLimiter(0)).toThrowError(RangeError);
    });
  });

  describe("kein API-Key in Fehlermeldungen", () => {
    const cases: Array<[string, () => Response]> = [
      ["404", () => status(404)],
      ["401", () => status(401)],
      ["400", () => status(400)],
      ["500", () => status(500)],
      ["ungültiges JSON", () => new Response("<html>", { status: 200 })],
      [
        "Netzwerkfehler mit URL",
        () => {
          throw new TypeError(
            `fetch failed: https://api.themoviedb.org/3/movie/1?api_key=${API_KEY}`,
          );
        },
      ],
    ];

    it.each(cases)("%s", async (_name, handler) => {
      const { client } = setup(handler);

      const error = await catchError(client.getMovie(1));

      expect(error).toBeInstanceOf(TmdbError);
      expect(error.message).not.toContain(API_KEY);
      expect(String(error.stack)).not.toContain(API_KEY);
      expect(JSON.stringify(error)).not.toContain(API_KEY);
    });
  });

  describe("createTmdbClientFromEnv", () => {
    it("übernimmt Key, Sprache und Region aus der Umgebung", async () => {
      const fetchMock = vi.fn((_input: FetchArgs[0], _init?: FetchArgs[1]) =>
        Promise.resolve(
          json({
            ...movieResponse,
            release_dates: {
              results: [
                { iso_3166_1: "CH", release_dates: [{ type: 3, release_date: "2020-01-01" }] },
                { iso_3166_1: "FR", release_dates: [{ type: 3, release_date: "2020-02-02" }] },
              ],
            },
          }),
        ),
      );
      const client = createTmdbClientFromEnv(
        { TMDB_API_KEY: API_KEY, TMDB_LANGUAGE: "fr-FR", TMDB_REGION: "FR" },
        { fetch: fetchMock as unknown as typeof fetch },
      );

      const movie = await client.getMovie(603);

      const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
      expect(url.searchParams.get("language")).toBe("fr-FR");
      expect(url.searchParams.get("api_key")).toBe(API_KEY);
      expect(movie.theatricalReleaseDate).toBe("2020-02-02");
    });

    it("schlägt ohne Key mit klarer Meldung fehl", () => {
      expect(() =>
        createTmdbClientFromEnv({
          TMDB_API_KEY: undefined,
          TMDB_LANGUAGE: "de-DE",
          TMDB_REGION: "CH",
        }),
      ).toThrowError(/TMDB_API_KEY ist nicht gesetzt/);
    });
  });
});
