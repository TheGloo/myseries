import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockApi, searchPageFixture } from "@/test/api-mock";

import {
  ApiError,
  getTitle,
  isRateLimited,
  isRateLimitError,
  parseRetryAfter,
  searchTitles,
  TITLE_FETCH_TIMEOUT_MS,
} from "./api";

/** fetch-Mock, der nie antwortet, sondern erst beim Abbruch über das Signal scheitert. */
function hangingFetch() {
  const fetchMock = vi.fn(
    (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        signal?.addEventListener("abort", () => reject(signal.reason));
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("getTitle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // AbortSignal.timeout nutzt interne Timer, die Fake-Timer nicht erfassen;
    // deshalb wird es durch eine gleichwertige Variante mit setTimeout ersetzt.
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
      const controller = new AbortController();
      setTimeout(
        () => controller.abort(new DOMException("The operation timed out.", "TimeoutError")),
        ms,
      );
      return controller.signal;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("setzt ein Timeout von 15 s und umgeht den Data-Cache", async () => {
    const fetchMock = hangingFetch();

    void getTitle("movie-603").catch(() => undefined);

    expect(TITLE_FETCH_TIMEOUT_MS).toBe(15_000);
    expect(AbortSignal.timeout).toHaveBeenCalledWith(TITLE_FETCH_TIMEOUT_MS);
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.cache).toBe("no-store");
    expect(init).not.toHaveProperty("next");
    await vi.runAllTimersAsync();
  });

  it("bricht nach dem Timeout mit einem ApiError ab", async () => {
    hangingFetch();

    const result = getTitle("movie-603");
    const settled = vi.fn();
    result.then(settled, settled);

    await vi.advanceTimersByTimeAsync(TITLE_FETCH_TIMEOUT_MS - 1);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).message).toBe(
      "API nicht erreichbar: Zeitüberschreitung oder Abbruch",
    );
  });

  it("behandelt einen Abbruch beim Lesen des Bodys als ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const response = new Response("{}", { status: 200 });
        vi.spyOn(response, "json").mockRejectedValue(
          new DOMException("The operation timed out.", "TimeoutError"),
        );
        return response;
      }),
    );

    const error = await getTitle("movie-603").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
    expect((error as ApiError).message).toBe(
      "API-Antwort nicht lesbar: Zeitüberschreitung oder Abbruch",
    );
  });
});

describe("searchTitles", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("liefert bei 200 die Ergebnisseite", async () => {
    mockApi(() => ({ body: searchPageFixture }));

    await expect(searchTitles("matrix")).resolves.toEqual(searchPageFixture);
  });

  it("wirft bei 429 einen erkennbaren Rate-Limit-Fehler mit Code und Retry-After", async () => {
    mockApi(() => ({
      status: 429,
      body: { error: { code: "RATE_LIMITED", message: "Zu viele Anfragen." } },
      headers: { "retry-after": "17" },
    }));

    const error = await searchTitles("matrix").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(isRateLimitError(error)).toBe(true);
    expect((error as ApiError).status).toBe(429);
    expect((error as ApiError).code).toBe("RATE_LIMITED");
    expect((error as ApiError).retryAfterSeconds).toBe(17);
  });

  it("erkennt 429 auch ohne lesbaren Body und ohne Retry-After", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Too Many Requests", { status: 429 })),
    );

    const error = await searchTitles("matrix").catch((e: unknown) => e);
    expect(isRateLimitError(error)).toBe(true);
    expect((error as ApiError).code).toBeNull();
    expect((error as ApiError).retryAfterSeconds).toBeNull();
  });

  it("wirft bei 500 einen Fehler, der kein Rate-Limit ist", async () => {
    mockApi(() => ({
      status: 500,
      body: { error: { code: "INTERNAL_ERROR", message: "Interner Fehler" } },
    }));

    const error = await searchTitles("matrix").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(500);
    expect((error as ApiError).code).toBe("INTERNAL_ERROR");
    expect(isRateLimitError(error)).toBe(false);
  });

  it("wirft bei einem Netzwerkfehler einen Fehler, der kein Rate-Limit ist", async () => {
    mockApi(() => new TypeError("fetch failed"));

    const error = await searchTitles("matrix").catch((e: unknown) => e);
    expect((error as ApiError).status).toBe(0);
    expect(isRateLimitError(error)).toBe(false);
  });
});

describe("isRateLimited", () => {
  it("erkennt Status 429 und den Code RATE_LIMITED", () => {
    expect(isRateLimited(429)).toBe(true);
    expect(isRateLimited(403, "RATE_LIMITED")).toBe(true);
    expect(isRateLimited(500, "INTERNAL_ERROR")).toBe(false);
    expect(isRateLimited(0)).toBe(false);
  });
});

describe("parseRetryAfter", () => {
  it("liest Sekunden und HTTP-Datum, sonst null", () => {
    const now = Date.parse("2026-12-10T10:00:00Z");
    expect(parseRetryAfter("60", now)).toBe(60);
    expect(parseRetryAfter("Thu, 10 Dec 2026 10:00:05 GMT", now)).toBe(5);
    expect(parseRetryAfter("Thu, 10 Dec 2026 09:00:00 GMT", now)).toBe(0);
    expect(parseRetryAfter(null, now)).toBeNull();
    expect(parseRetryAfter("bald", now)).toBeNull();
  });
});
