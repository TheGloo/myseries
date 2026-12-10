// @vitest-environment node
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse, userFixture } from "@/test/auth-mock";

import { CLIENT_IP_HEADER, PROXY_SECRET_HEADER } from "@/lib/client-ip-headers";

import { config, proxy } from "./proxy";

function request(path: string, cookie?: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    headers: cookie ? { ...headers, cookie: `myseries_session=${cookie}` } : headers,
  });
}

/** Request-Header, die der Proxy per NextResponse.next({ request }) weiterreicht. */
function forwardedHeader(response: Response, name: string): string | null {
  return response.headers.get(`x-middleware-request-${name}`);
}

describe("proxy (Routenschutz)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("leitet geschützte Pfade ohne Cookie auf /login?next=… um", async () => {
    const response = await proxy(request("/profil?tab=1"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fprofil%3Ftab%3D1",
    );
  });

  it("leitet /einstellungen/privatsphaere ohne Cookie auf /login?next=… um", async () => {
    const response = await proxy(request("/einstellungen/privatsphaere"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Feinstellungen%2Fprivatsphaere",
    );
  });

  it("leitet /watchlists und Listendetails ohne Cookie auf /login?next=… um", async () => {
    const overview = await proxy(request("/watchlists"));
    expect(overview.status).toBe(307);
    expect(overview.headers.get("location")).toBe("http://localhost:3000/login?next=%2Fwatchlists");
    const detail = await proxy(request("/watchlists/abc?status=watched"));
    expect(detail.status).toBe(307);
    expect(detail.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fwatchlists%2Fabc%3Fstatus%3Dwatched",
    );
  });

  it("leitet /freunde ohne Cookie auf /login?next=… um", async () => {
    const response = await proxy(request("/freunde"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/login?next=%2Ffreunde");
  });

  it("lässt geschützte Pfade mit Cookie und öffentliche Pfade passieren", async () => {
    const fetchMock = mockFetchResponse(200, { user: userFixture });
    expect((await proxy(request("/profil", "token"))).headers.get("location")).toBeNull();
    expect((await proxy(request("/search"))).headers.get("location")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("leitet Eingeloggte von /login auf einen sicheren next-Pfad weiter", async () => {
    const fetchMock = mockFetchResponse(200, { user: userFixture });
    const response = await proxy(request("/login?next=%2Fprofil", "token"));
    expect(response.headers.get("location")).toBe("http://localhost:3000/profil");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:3001/auth/me");
    expect(new Headers(init.headers).get("cookie")).toBe("myseries_session=token");
  });

  it("verwirft absolute und protokollrelative next-URLs", async () => {
    mockFetchResponse(200, { user: userFixture });
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example"]) {
      const response = await proxy(
        request(`/registrieren?${new URLSearchParams({ next }).toString()}`, "token"),
      );
      expect(response.headers.get("location")).toBe("http://localhost:3000/");
    }
  });

  it("setzt Client-IP und Secret auch für die eigene /auth/me-Abfrage", async () => {
    vi.stubEnv("PROXY_SECRET", "geheim");
    const fetchMock = mockFetchResponse(200, { user: userFixture });
    await proxy(
      request("/login", "token", {
        "x-forwarded-for": "203.0.113.7",
        [CLIENT_IP_HEADER]: "6.6.6.6",
      }),
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get(CLIENT_IP_HEADER)).toBe("203.0.113.7");
    expect(headers.get(PROXY_SECRET_HEADER)).toBe("geheim");
  });

  it("zeigt /login bei ungültiger Session und löscht das Cookie", async () => {
    mockFetchResponse(401, { error: { code: "UNAUTHORIZED", message: "x" } });
    const response = await proxy(request("/login", "abgelaufen"));
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toMatch(/myseries_session=;/);
  });
});

describe("proxy (Client-IP und Proxy-Secret)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("läuft für /api/... und weiterhin für Seiten, nicht für Next-Interna und Dateien", () => {
    const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url });
    expect(matches("/api/titles/search?q=matrix")).toBe(true);
    expect(matches("/api/auth/login")).toBe(true);
    expect(matches("/profil")).toBe(true);
    expect(matches("/")).toBe(true);
    expect(matches("/_next/static/chunk.js")).toBe(false);
    expect(matches("/favicon.ico")).toBe(false);
  });

  it("setzt beide Header und überschreibt vom Client gesendete Werte", async () => {
    vi.stubEnv("PROXY_SECRET", "geheim");
    const response = await proxy(
      request("/search", undefined, {
        "x-forwarded-for": " 203.0.113.7 , 10.0.0.1",
        [CLIENT_IP_HEADER]: "6.6.6.6",
        [PROXY_SECRET_HEADER]: "gefaelscht",
      }),
    );
    expect(forwardedHeader(response, CLIENT_IP_HEADER)).toBe("203.0.113.7");
    expect(forwardedHeader(response, PROXY_SECRET_HEADER)).toBe("geheim");
  });

  it("setzt die Header für /api/... ohne Login-Redirect und ohne Session-Abfrage", async () => {
    vi.stubEnv("PROXY_SECRET", "geheim");
    const fetchMock = mockFetchResponse(200, { user: userFixture });
    for (const [path, cookie] of [
      ["/api/me/watchlists", undefined],
      ["/api/profil", undefined],
      ["/api/login?next=%2Fprofil", "token"],
    ] as const) {
      const response = await proxy(
        request(path, cookie, {
          "x-forwarded-for": "203.0.113.7",
          [CLIENT_IP_HEADER]: "6.6.6.6",
        }),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(forwardedHeader(response, CLIENT_IP_HEADER)).toBe("203.0.113.7");
      expect(forwardedHeader(response, PROXY_SECRET_HEADER)).toBe("geheim");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("entfernt ohne PROXY_SECRET die Client-Werte und setzt keine", async () => {
    vi.stubEnv("PROXY_SECRET", "");
    for (const path of ["/search", "/api/titles/search?q=x"]) {
      const response = await proxy(
        request(path, undefined, {
          "x-forwarded-for": "203.0.113.7",
          [CLIENT_IP_HEADER]: "6.6.6.6",
          [PROXY_SECRET_HEADER]: "gefaelscht",
        }),
      );
      expect(forwardedHeader(response, CLIENT_IP_HEADER)).toBeNull();
      expect(forwardedHeader(response, PROXY_SECRET_HEADER)).toBeNull();
      expect(response.headers.get("x-middleware-override-headers")).not.toMatch(/x-myseries-/);
    }
  });

  it("entfernt ohne Client-IP die Client-Werte und setzt keine", async () => {
    vi.stubEnv("PROXY_SECRET", "geheim");
    const response = await proxy(
      request("/api/titles/search?q=x", undefined, {
        [CLIENT_IP_HEADER]: "6.6.6.6",
        [PROXY_SECRET_HEADER]: "gefaelscht",
      }),
    );
    expect(forwardedHeader(response, CLIENT_IP_HEADER)).toBeNull();
    expect(forwardedHeader(response, PROXY_SECRET_HEADER)).toBeNull();
  });
});
