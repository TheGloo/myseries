import { describe, expect, it } from "vitest";

import { apiRewrites, PRODUCTION_BUILD_PHASE } from "./api-rewrite";

describe("apiRewrites", () => {
  it("leitet /api/* auf API_URL weiter und entfernt abschliessende Slashes", () => {
    expect(apiRewrites(PRODUCTION_BUILD_PHASE, { API_URL: " https://api.example.com/ " })).toEqual([
      { source: "/api/:path*", destination: "https://api.example.com/:path*" },
    ]);
  });

  it("bricht den Produktions-Build ohne API_URL mit klarer Meldung ab", () => {
    expect(() => apiRewrites(PRODUCTION_BUILD_PHASE, {})).toThrow(/API_URL fehlt/);
    expect(() => apiRewrites(PRODUCTION_BUILD_PHASE, { API_URL: "  " })).toThrow(/API_URL fehlt/);
  });

  it("nutzt ausserhalb des Produktions-Builds localhost als Default", () => {
    expect(apiRewrites("phase-development-server", {})).toEqual([
      { source: "/api/:path*", destination: "http://localhost:3001/:path*" },
    ]);
  });

  it("weist ungültige API_URL zurück", () => {
    expect(() => apiRewrites(PRODUCTION_BUILD_PHASE, { API_URL: "api.example.com" })).toThrow(
      /keine gültige URL/,
    );
    expect(() => apiRewrites(PRODUCTION_BUILD_PHASE, { API_URL: "ftp://api.example.com" })).toThrow(
      /http:\/\/ oder https:\/\//,
    );
  });
});
