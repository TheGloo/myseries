import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { episodeParamsSchema, seasonParamsSchema, titleParamsSchema } from "./routes.js";

// Diese Tests brauchen keine Datenbank: Ohne Session-Cookie weist requireAuth vor jedem
// DB-Zugriff ab, und die Validierung wird direkt an den Zod-Schemas geprüft.

const WEB_URL = "http://localhost:3000";

describe("Progress-Routen ohne Session (ohne DB)", () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it.each([
    ["GET", "/me/progress/titles/tv-1399"],
    ["PUT", "/me/progress/episodes/abc"],
    ["DELETE", "/me/progress/episodes/abc"],
    ["PUT", "/me/progress/titles/tv-1399/seasons/1"],
    ["DELETE", "/me/progress/titles/tv-1399/seasons/1"],
  ] as const)("%s %s liefert 401", async (method, url) => {
    const response = await app.inject({
      method,
      url,
      headers: method === "GET" ? {} : { origin: WEB_URL, "content-type": "application/json" },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("UNAUTHENTICATED");
  });

  it.each([
    ["PUT", "/me/progress/episodes/abc"],
    ["DELETE", "/me/progress/titles/tv-1399/seasons/1"],
  ] as const)("%s %s mit falschem Origin liefert 403", async (method, url) => {
    const response = await app.inject({
      method,
      url,
      headers: { origin: "https://evil.example.com", "content-type": "application/json" },
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("INVALID_ORIGIN");
  });
});

describe("Progress-Schemas", () => {
  it("Titel-ID im öffentlichen Format", () => {
    expect(titleParamsSchema.parse({ titleId: "tv-1399" }).titleId).toEqual({
      type: "tv",
      tmdbId: 1399,
    });
    for (const titleId of ["1399", "tv-0", "tv-99999999999", "book-1", ""]) {
      expect(titleParamsSchema.safeParse({ titleId }).success).toBe(false);
    }
  });

  it("Episoden-ID: 1–64 Zeichen, nur [A-Za-z0-9_-]", () => {
    expect(episodeParamsSchema.parse({ episodeId: "cm1abc_-9" }).episodeId).toBe("cm1abc_-9");
    for (const episodeId of ["", "x".repeat(65), "a b", "a/b", "ä"]) {
      expect(episodeParamsSchema.safeParse({ episodeId }).success).toBe(false);
    }
  });

  it("Staffelnummer: Ganzzahl 0–9999", () => {
    expect(seasonParamsSchema.parse({ titleId: "tv-1", seasonNumber: "0" }).seasonNumber).toBe(0);
    expect(seasonParamsSchema.parse({ titleId: "tv-1", seasonNumber: "12" }).seasonNumber).toBe(12);
    for (const seasonNumber of ["-1", "1.5", "01", "abc", "", "10000", " 1"]) {
      expect(seasonParamsSchema.safeParse({ titleId: "tv-1", seasonNumber }).success).toBe(false);
    }
  });
});
