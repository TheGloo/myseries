import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, getTitle, TITLE_FETCH_TIMEOUT_MS } from "./api";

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
