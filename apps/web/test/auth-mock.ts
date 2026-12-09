import { vi } from "vitest";

/** Router-Mock für Client-Komponenten, die `useRouter` aus next/navigation verwenden. */
export const routerMock = {
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  prefetch: vi.fn(),
};

/** Ersetzt `fetch` durch einen Mock, der für jede Anfrage dieselbe JSON-Antwort liefert. */
export function mockFetchResponse(status: number, body?: unknown): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(
    async () =>
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export const userFixture = {
  id: "u1",
  email: "anna@example.com",
  username: "anna",
  displayName: "Anna Muster",
  avatarUrl: null,
  createdAt: "2026-12-01T10:00:00.000Z",
};
