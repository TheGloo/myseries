import { vi } from "vitest";

import type { SearchPage, Title } from "@/lib/api";

/** Ersetzt `fetch` durch einen Mock, der für eine URL eine JSON-Antwort mit Status liefert. */
export function mockApi(
  handler: (
    url: URL,
  ) => { status?: number; body: unknown; headers?: Record<string, string> } | Error,
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const result = handler(new URL(String(input)));
    if (result instanceof Error) {
      throw result;
    }
    return new Response(JSON.stringify(result.body), {
      status: result.status ?? 200,
      headers: { "content-type": "application/json", ...result.headers },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export const searchPageFixture: SearchPage = {
  page: 1,
  totalPages: 3,
  results: [
    {
      id: "movie-603",
      type: "movie",
      tmdbId: 603,
      name: "The Matrix",
      posterPath: "/matrix.jpg",
      releaseDate: "1999-03-31",
      overview: "Ein Hacker erfährt die Wahrheit.",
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
};

/**
 * Titel-Fixtures: interne ID (`id`, cuid-artig) und öffentliche ID (`publicId`) sind absichtlich
 * verschieden, damit eine Verwechslung in Tests auffällt (API-Routen erwarten die öffentliche ID).
 */
export const movieFixture: Title = {
  id: "clx0internal603",
  publicId: "movie-603",
  type: "movie",
  tmdbId: 603,
  name: "The Matrix",
  originalName: "The Matrix",
  posterPath: "/matrix.jpg",
  backdropPath: "/matrix-backdrop.jpg",
  overview: "Ein Hacker erfährt die Wahrheit über seine Realität.",
  genres: ["Action", "Science Fiction"],
  releaseDate: "1999-03-31",
  runtime: 136,
  status: "Released",
  fetchedAt: "2026-12-01T10:00:00.000Z",
};

export const seriesFixture: Title = {
  id: "clx0internal1399",
  publicId: "tv-1399",
  type: "tv",
  tmdbId: 1399,
  name: "Game of Thrones",
  originalName: "Game of Thrones",
  posterPath: null,
  backdropPath: null,
  overview: "Sieben Königreiche kämpfen um den Eisernen Thron.",
  genres: ["Drama"],
  releaseDate: "2011-04-17",
  runtime: null,
  status: "Ended",
  fetchedAt: "2026-12-01T10:00:00.000Z",
  seasons: [
    {
      seasonNumber: 1,
      name: "Staffel 1",
      overview: null,
      airDate: "2011-04-17",
      posterPath: null,
      episodeCount: 2,
      episodes: [
        {
          id: "ep-1-1",
          episodeNumber: 1,
          name: "Der Winter naht",
          overview: null,
          airDate: "2011-04-17",
          runtime: 62,
        },
        {
          id: "ep-1-2",
          episodeNumber: 2,
          name: "Der Königsweg",
          overview: null,
          airDate: "2011-04-24",
          runtime: 56,
        },
      ],
    },
    {
      seasonNumber: 2,
      name: "Staffel 2",
      overview: null,
      airDate: "2012-04-01",
      posterPath: null,
      episodeCount: 1,
      episodes: [
        {
          id: "ep-2-1",
          episodeNumber: 1,
          name: "Der Norden vergisst nicht",
          overview: null,
          airDate: null,
          runtime: null,
        },
      ],
    },
  ],
};
