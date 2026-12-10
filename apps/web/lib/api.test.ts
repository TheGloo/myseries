import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, getTitle, searchTitles, TITLE_FETCH_TIMEOUT_MS } from "./api";
import { CLIENT_IP_HEADER, PROXY_SECRET_HEADER } from "./client-ip-headers";

/** Header des eingehenden Requests, die `headers()` aus next/headers liefert. */
const incomingHeaders = vi.hoisted(() => ({ current: new Headers() }));

vi.mock("next/headers", () => ({
  headers: async () => incomingHeaders.current,
}));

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
    // fetch folgt erst nach dem asynchronen headers() (Client-IP-Header).
    await vi.advanceTimersByTimeAsync(0);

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

describe("getJson (Client-IP und Proxy-Secret)", () => {
  afterEach(() => {
    incomingHeaders.current = new Headers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function okFetch() {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ page: 1, totalPages: 1, results: [] })),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  function sentHeaders(fetchMock: ReturnType<typeof okFetch>): Headers {
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    return new Headers(init.headers);
  }

  it("sendet Client-IP aus x-forwarded-for und Secret an /titles/search", async () => {
    vi.stubEnv("PROXY_SECRET", "geheim");
    incomingHeaders.current = new Headers({
      "x-forwarded-for": "203.0.113.7, 10.0.0.1",
      [CLIENT_IP_HEADER]: "6.6.6.6",
    });
    const fetchMock = okFetch();
    await searchTitles("matrix");
    const headers = sentHeaders(fetchMock);
    expect(headers.get(CLIENT_IP_HEADER)).toBe("203.0.113.7");
    expect(headers.get(PROXY_SECRET_HEADER)).toBe("geheim");
    expect(headers.get("accept")).toBe("application/json");
  });

  it("sendet ohne PROXY_SECRET keinen der beiden Header", async () => {
    vi.stubEnv("PROXY_SECRET", "");
    incomingHeaders.current = new Headers({ "x-forwarded-for": "203.0.113.7" });
    const fetchMock = okFetch();
    await searchTitles("matrix");
    const headers = sentHeaders(fetchMock);
    expect(headers.get(CLIENT_IP_HEADER)).toBeNull();
    expect(headers.get(PROXY_SECRET_HEADER)).toBeNull();
  });

  it("sendet ohne Client-IP keinen der beiden Header", async () => {
    vi.stubEnv("PROXY_SECRET", "geheim");
    const fetchMock = okFetch();
    await searchTitles("matrix");
    const headers = sentHeaders(fetchMock);
    expect(headers.get(CLIENT_IP_HEADER)).toBeNull();
    expect(headers.get(PROXY_SECRET_HEADER)).toBeNull();
  });
});
