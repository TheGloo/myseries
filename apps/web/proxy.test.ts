// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse, userFixture } from "@/test/auth-mock";

import { proxy } from "./proxy";

function request(path: string, cookie?: string): NextRequest {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    headers: cookie ? { cookie: `myseries_session=${cookie}` } : {},
  });
}

describe("proxy (Routenschutz)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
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

  it("zeigt /login bei ungültiger Session und löscht das Cookie", async () => {
    mockFetchResponse(401, { error: { code: "UNAUTHORIZED", message: "x" } });
    const response = await proxy(request("/login", "abgelaufen"));
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("set-cookie")).toMatch(/myseries_session=;/);
  });
});
