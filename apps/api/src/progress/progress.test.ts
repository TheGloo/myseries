import { TitleType, getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

const alice = { email: "alice@example.com", username: "alice", password: "sehr-geheimes-passwort" };
const bob = { email: "bob@example.com", username: "bob", password: "noch-geheimeres-passwort" };

const SHOW_ID = 1399;
const SHOW = `tv-${SHOW_ID}`;

let app: FastifyInstance;

type Method = "GET" | "POST" | "PUT" | "DELETE";

function call(method: Method, url: string, options: { token?: string; origin?: string } = {}) {
  const headers: Record<string, string> = {};
  if (method !== "GET") {
    headers.origin = options.origin ?? WEB_URL;
    headers["content-type"] = "application/json";
  }
  return app.inject({
    method,
    url,
    headers,
    payload: method === "POST" ? JSON.stringify({}) : undefined,
    cookies: options.token === undefined ? {} : { [SESSION_COOKIE_NAME]: options.token },
  });
}

function sessionToken(response: LightMyRequestResponse): string {
  const value = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)?.value;
  expect(value).toBeDefined();
  return value ?? "";
}

async function register(user: typeof alice): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/auth/register",
    headers: { origin: WEB_URL, "content-type": "application/json" },
    payload: JSON.stringify(user),
  });
  expect(response.statusCode).toBe(201);
  return sessionToken(response);
}

/**
 * Legt eine Serie mit den angegebenen Staffeln an (Staffelnummer → Anzahl Episoden) und liefert
 * die Episoden-IDs je Staffel, aufsteigend nach Episodennummer.
 */
async function createShow(
  tmdbId: number,
  seasons: Record<number, number>,
): Promise<Map<number, string[]>> {
  const title = await prisma.title.create({
    data: {
      tmdbId,
      type: TitleType.TV,
      name: `Serie ${tmdbId}`,
      genres: [],
      fetchedAt: new Date(),
    },
  });
  const result = new Map<number, string[]>();
  for (const [key, count] of Object.entries(seasons)) {
    const seasonNumber = Number(key);
    const season = await prisma.season.create({
      data: {
        titleId: title.id,
        seasonNumber,
        name: `Staffel ${seasonNumber}`,
        episodeCount: count,
        episodes: {
          create: Array.from({ length: count }, (_, i) => ({
            episodeNumber: i + 1,
            name: `S${seasonNumber}E${i + 1}`,
          })),
        },
      },
      include: { episodes: { orderBy: { episodeNumber: "asc" } } },
    });
    result.set(
      seasonNumber,
      season.episodes.map((episode) => episode.id),
    );
  }
  return result;
}

async function watched(token: string, titleId = SHOW): Promise<string[]> {
  const response = await call("GET", `/me/progress/titles/${titleId}`, { token });
  expect(response.statusCode).toBe(200);
  return response.json().watchedEpisodeIds as string[];
}

function episodes(map: Map<number, string[]>, seasonNumber: number): string[] {
  return map.get(seasonNumber) ?? [];
}

describe.skipIf(!dbReady)("Progress-API (mit Test-DB)", () => {
  beforeEach(async () => {
    await resetDatabase();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true }, prisma });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("einzelne Episoden", () => {
    it("ohne Fortschritt ist die Liste leer", async () => {
      const token = await register(alice);
      await createShow(SHOW_ID, { 1: 3 });
      expect(await watched(token)).toEqual([]);
    });

    it("markieren und entmarkieren", async () => {
      const token = await register(alice);
      const show = await createShow(SHOW_ID, { 1: 3 });
      const [e1, e2] = episodes(show, 1);

      expect((await call("PUT", `/me/progress/episodes/${e2}`, { token })).statusCode).toBe(204);
      expect((await call("PUT", `/me/progress/episodes/${e1}`, { token })).statusCode).toBe(204);
      expect(await watched(token)).toEqual([e1, e2]);

      const del = await call("DELETE", `/me/progress/episodes/${e1}`, { token });
      expect(del.statusCode).toBe(204);
      expect(del.body).toBe("");
      expect(await watched(token)).toEqual([e2]);
    });

    it("doppeltes PUT und DELETE sind idempotent", async () => {
      const token = await register(alice);
      const show = await createShow(SHOW_ID, { 1: 2 });
      const [e1] = episodes(show, 1);

      for (let i = 0; i < 2; i++) {
        expect((await call("PUT", `/me/progress/episodes/${e1}`, { token })).statusCode).toBe(204);
      }
      expect(await prisma.episodeProgress.count()).toBe(1);

      const parallel = await Promise.all(
        Array.from({ length: 5 }, () => call("PUT", `/me/progress/episodes/${e1}`, { token })),
      );
      expect(parallel.map((r) => r.statusCode)).toEqual([204, 204, 204, 204, 204]);
      expect(await prisma.episodeProgress.count()).toBe(1);

      for (let i = 0; i < 2; i++) {
        const response = await call("DELETE", `/me/progress/episodes/${e1}`, { token });
        expect(response.statusCode).toBe(204);
      }
      expect(await prisma.episodeProgress.count()).toBe(0);
    });

    it("unbekannte Episode liefert 404, ungültige ID 400", async () => {
      const token = await register(alice);
      for (const method of ["PUT", "DELETE"] as const) {
        const missing = await call(method, "/me/progress/episodes/gibtsnicht", { token });
        expect(missing.statusCode).toBe(404);
        expect(missing.json().error.code).toBe("NOT_FOUND");

        const invalid = await call(method, `/me/progress/episodes/${"x".repeat(65)}`, { token });
        expect(invalid.statusCode).toBe(400);
      }
    });
  });

  describe("Staffeln", () => {
    it("Staffel markieren setzt alle Episoden der Staffel (idempotent)", async () => {
      const token = await register(alice);
      const show = await createShow(SHOW_ID, { 1: 3, 2: 2 });
      // Eine Episode ist schon gesehen: skipDuplicates darf nicht scheitern.
      await call("PUT", `/me/progress/episodes/${episodes(show, 1)[1]}`, { token });

      for (let i = 0; i < 2; i++) {
        const response = await call("PUT", `/me/progress/titles/${SHOW}/seasons/1`, { token });
        expect(response.statusCode).toBe(204);
      }
      expect(await watched(token)).toEqual(episodes(show, 1));
      expect(await prisma.episodeProgress.count()).toBe(3);
    });

    it("Staffel entmarkieren entfernt nur diese Staffel", async () => {
      const token = await register(alice);
      const show = await createShow(SHOW_ID, { 1: 3, 2: 2 });
      const other = await createShow(SHOW_ID + 1, { 1: 2 });
      await call("PUT", `/me/progress/titles/${SHOW}/seasons/1`, { token });
      await call("PUT", `/me/progress/titles/${SHOW}/seasons/2`, { token });
      await call("PUT", `/me/progress/titles/tv-${SHOW_ID + 1}/seasons/1`, { token });

      const response = await call("DELETE", `/me/progress/titles/${SHOW}/seasons/1`, { token });
      expect(response.statusCode).toBe(204);
      expect(await watched(token)).toEqual(episodes(show, 2));
      expect(await watched(token, `tv-${SHOW_ID + 1}`)).toEqual(episodes(other, 1));

      const again = await call("DELETE", `/me/progress/titles/${SHOW}/seasons/1`, { token });
      expect(again.statusCode).toBe(204);
    });

    it("Staffel ohne Episoden liefert 204", async () => {
      const token = await register(alice);
      await createShow(SHOW_ID, { 0: 0 });
      const response = await call("PUT", `/me/progress/titles/${SHOW}/seasons/0`, { token });
      expect(response.statusCode).toBe(204);
      expect(await watched(token)).toEqual([]);
    });

    it("unbekannte Staffel/Titel 404, Film 400, ungültige Parameter 400", async () => {
      const token = await register(alice);
      await createShow(SHOW_ID, { 1: 1 });
      await prisma.title.create({
        data: {
          tmdbId: 603,
          type: TitleType.MOVIE,
          name: "Matrix",
          genres: [],
          fetchedAt: new Date(),
        },
      });

      for (const method of ["PUT", "DELETE"] as const) {
        const season = await call(method, `/me/progress/titles/${SHOW}/seasons/7`, { token });
        expect(season.statusCode).toBe(404);

        const title = await call(method, "/me/progress/titles/tv-999/seasons/1", { token });
        expect(title.statusCode).toBe(404);

        const film = await call(method, "/me/progress/titles/movie-603/seasons/1", { token });
        expect(film.statusCode).toBe(400);
        expect(film.json().error.code).toBe("NOT_A_SERIES");

        for (const url of [
          "/me/progress/titles/serie-1/seasons/1",
          `/me/progress/titles/${SHOW}/seasons/-1`,
          `/me/progress/titles/${SHOW}/seasons/eins`,
        ]) {
          expect((await call(method, url, { token })).statusCode).toBe(400);
        }
      }
      expect(await prisma.episodeProgress.count()).toBe(0);
    });
  });

  describe("GET /me/progress/titles/:titleId", () => {
    it("unbekannter Titel 404, ungültige ID 400, Film ohne Episoden leer", async () => {
      const token = await register(alice);
      await prisma.title.create({
        data: {
          tmdbId: 603,
          type: TitleType.MOVIE,
          name: "Matrix",
          genres: [],
          fetchedAt: new Date(),
        },
      });
      expect((await call("GET", "/me/progress/titles/tv-999", { token })).statusCode).toBe(404);
      expect((await call("GET", "/me/progress/titles/abc", { token })).statusCode).toBe(400);
      expect(await watched(token, "movie-603")).toEqual([]);
    });

    it("liefert nur Episoden des angefragten Titels", async () => {
      const token = await register(alice);
      const show = await createShow(SHOW_ID, { 1: 2 });
      const other = await createShow(SHOW_ID + 1, { 1: 2 });
      await call("PUT", `/me/progress/episodes/${episodes(other, 1)[0]}`, { token });
      await call("PUT", `/me/progress/episodes/${episodes(show, 1)[1]}`, { token });
      expect(await watched(token)).toEqual([episodes(show, 1)[1]]);
    });
  });

  describe("Trennung pro User und Zugriffsschutz", () => {
    it("User B sieht und ändert den Fortschritt von A nicht", async () => {
      const tokenA = await register(alice);
      const tokenB = await register(bob);
      const show = await createShow(SHOW_ID, { 1: 3 });
      const [e1, e2] = episodes(show, 1);

      await call("PUT", `/me/progress/titles/${SHOW}/seasons/1`, { token: tokenA });
      expect(await watched(tokenB)).toEqual([]);

      await call("PUT", `/me/progress/episodes/${e2}`, { token: tokenB });
      await call("DELETE", `/me/progress/episodes/${e1}`, { token: tokenB });
      await call("DELETE", `/me/progress/titles/${SHOW}/seasons/1`, { token: tokenB });

      expect(await watched(tokenA)).toEqual(episodes(show, 1));
      expect(await watched(tokenB)).toEqual([]);
    });

    it("ohne Session 401", async () => {
      const show = await createShow(SHOW_ID, { 1: 1 });
      const [e1] = episodes(show, 1);
      for (const [method, url] of [
        ["GET", `/me/progress/titles/${SHOW}`],
        ["PUT", `/me/progress/episodes/${e1}`],
        ["DELETE", `/me/progress/episodes/${e1}`],
        ["PUT", `/me/progress/titles/${SHOW}/seasons/1`],
        ["DELETE", `/me/progress/titles/${SHOW}/seasons/1`],
      ] as const) {
        const response = await call(method, url);
        expect(response.statusCode).toBe(401);
      }
      expect(await prisma.episodeProgress.count()).toBe(0);
    });

    it("falscher Origin 403", async () => {
      const token = await register(alice);
      const show = await createShow(SHOW_ID, { 1: 1 });
      const [e1] = episodes(show, 1);
      const origin = "https://evil.example.com";
      for (const [method, url] of [
        ["PUT", `/me/progress/episodes/${e1}`],
        ["DELETE", `/me/progress/episodes/${e1}`],
        ["PUT", `/me/progress/titles/${SHOW}/seasons/1`],
        ["DELETE", `/me/progress/titles/${SHOW}/seasons/1`],
      ] as const) {
        const response = await call(method, url, { token, origin });
        expect(response.statusCode).toBe(403);
        expect(response.json().error.code).toBe("INVALID_ORIGIN");
      }
      expect(await prisma.episodeProgress.count()).toBe(0);
    });
  });
});
