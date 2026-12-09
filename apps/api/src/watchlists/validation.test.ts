import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import {
  addItemSchema,
  createWatchlistSchema,
  listQuerySchema,
  updateItemSchema,
} from "./routes.js";

// Diese Tests brauchen keine Datenbank: Ohne Session-Cookie weist requireAuth vor jedem
// DB-Zugriff ab, und die Validierung wird direkt an den Zod-Schemas geprüft.

const WEB_URL = "http://localhost:3000";

describe("Watchlist-Routen ohne Session (ohne DB)", () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it.each([
    ["GET", "/watchlists"],
    ["POST", "/watchlists"],
    ["GET", "/watchlists/abc?status=WATCHED"],
    ["PATCH", "/watchlists/abc"],
    ["DELETE", "/watchlists/abc"],
    ["POST", "/watchlists/abc/items"],
    ["PATCH", "/watchlists/abc/items/def"],
    ["DELETE", "/watchlists/abc/items/def"],
    ["GET", "/titles/movie-603/watchlist-membership"],
  ] as const)("%s %s liefert 401", async (method, url) => {
    const response = await app.inject({
      method,
      url,
      headers: { origin: WEB_URL, "content-type": "application/json" },
      payload: method === "GET" ? undefined : "{}",
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("UNAUTHENTICATED");
  });

  it("falscher Origin liefert 403", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/watchlists",
      headers: { origin: "https://evil.example.com", "content-type": "application/json" },
      payload: JSON.stringify({ name: "X" }),
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("INVALID_ORIGIN");
  });
});

describe("Watchlist-Schemas", () => {
  it("Name: getrimmt, 1–60 Zeichen", () => {
    expect(createWatchlistSchema.parse({ name: "  Krimis " }).name).toBe("Krimis");
    expect(createWatchlistSchema.safeParse({ name: "x".repeat(60) }).success).toBe(true);
    for (const name of ["", "   ", "x".repeat(61), 1, null]) {
      expect(createWatchlistSchema.safeParse({ name }).success).toBe(false);
    }
  });

  it("Status nur PLANNED/WATCHING/WATCHED", () => {
    expect(listQuerySchema.parse({}).status).toBeUndefined();
    expect(listQuerySchema.parse({ status: "WATCHING" }).status).toBe("WATCHING");
    for (const status of ["watching", "DONE", "", ["WATCHED", "PLANNED"]]) {
      expect(listQuerySchema.safeParse({ status }).success).toBe(false);
    }
  });

  it("Titel-ID im öffentlichen Format", () => {
    expect(addItemSchema.parse({ titleId: "tv-1399" }).titleId).toEqual({
      type: "tv",
      tmdbId: 1399,
      raw: "tv-1399",
    });
    for (const titleId of ["1399", "movie-0", "movie-99999999999", "book-1", 5]) {
      expect(addItemSchema.safeParse({ titleId }).success).toBe(false);
    }
  });

  it("Item-Änderung braucht status oder watchlistId", () => {
    expect(updateItemSchema.safeParse({}).success).toBe(false);
    expect(updateItemSchema.safeParse({ status: "WATCHED" }).success).toBe(true);
    expect(updateItemSchema.safeParse({ watchlistId: "abc" }).success).toBe(true);
    expect(updateItemSchema.safeParse({ watchlistId: "" }).success).toBe(false);
  });
});
