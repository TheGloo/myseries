import { vi } from "vitest";

import type { Watchlist, WatchlistItem } from "@/lib/watchlists";

export interface MockRequest {
  method: string;
  url: string;
  body: unknown;
}

/**
 * Ersetzt `fetch` durch einen Mock, der pro Anfrage (Methode, relative URL, JSON-Body) eine
 * Antwort liefert: `{ status, body }`; ohne Body wird eine leere Antwort gesendet (z. B. 204).
 */
export function mockWatchlistApi(
  handler: (request: MockRequest) => { status?: number; body?: unknown },
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request: MockRequest = {
      method: init?.method ?? "GET",
      url: String(input),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    const result = handler(request);
    const status = result.status ?? 200;
    return new Response(
      result.body === undefined || status === 204 ? null : JSON.stringify(result.body),
      { status, headers: { "content-type": "application/json" } },
    );
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Alle Anfragen eines fetch-Mocks als `MockRequest`. */
export function requestsOf(fetchMock: ReturnType<typeof vi.fn>): MockRequest[] {
  return fetchMock.mock.calls.map(([input, init]) => {
    const options = init as RequestInit | undefined;
    return {
      method: options?.method ?? "GET",
      url: String(input),
      body: typeof options?.body === "string" ? JSON.parse(options.body) : undefined,
    };
  });
}

export function watchlistFixture(overrides: Partial<Watchlist> = {}): Watchlist {
  return {
    id: "wl-default",
    name: "Meine Watchlist",
    isDefault: true,
    itemCount: 0,
    previewPosters: [],
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    ...overrides,
  };
}

export const defaultList = watchlistFixture({
  itemCount: 3,
  previewPosters: ["/poster-a.jpg", "/poster-b.jpg", "/poster-c.jpg"],
});
export const otherList = watchlistFixture({
  id: "wl-2",
  name: "Wochenende",
  isDefault: false,
  itemCount: 1,
  previewPosters: ["/poster-d.jpg"],
});

export function itemFixture(
  id: string,
  status: WatchlistItem["status"],
  title: Partial<WatchlistItem["title"]> & { name: string },
): WatchlistItem {
  const type = title.type ?? "movie";
  const tmdbId = title.tmdbId ?? 603;
  return {
    id,
    watchlistId: "wl-default",
    titleId: `${type}-${tmdbId}`,
    status,
    addedAt: "2026-12-02T10:00:00.000Z",
    updatedAt: "2026-12-02T10:00:00.000Z",
    title: {
      id: `${type}-${tmdbId}`,
      type,
      tmdbId,
      posterPath: null,
      releaseDate: null,
      ...title,
    },
  };
}
