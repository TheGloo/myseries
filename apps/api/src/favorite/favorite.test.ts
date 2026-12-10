import { TitleType, WatchStatus, getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

let app: FastifyInstance;

interface TestUser {
  id: string;
  token: string;
}

function request(
  method: "GET" | "PUT" | "DELETE",
  url: string,
  token?: string,
  body?: unknown,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    headers: {
      origin: WEB_URL,
      ...(method === "GET" ? {} : { "content-type": "application/json" }),
    },
    cookies: token === undefined ? {} : { [SESSION_COOKIE_NAME]: token },
    payload: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function register(username: string): Promise<TestUser> {
  const response = await app.inject({
    method: "POST",
    url: "/auth/register",
    headers: { origin: WEB_URL, "content-type": "application/json" },
    payload: JSON.stringify({
      email: `${username}@example.com`,
      username,
      password: "sehr-geheimes-passwort",
    }),
  });
  expect(response.statusCode).toBe(201);
  const token = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME)?.value ?? "";
  return { id: response.json<{ user: { id: string } }>().user.id, token };
}

async function createTitle(tmdbId: number, name: string, type: TitleType = TitleType.TV) {
  return prisma.title.create({
    data: {
      tmdbId,
      type,
      name,
      posterPath: `/p${tmdbId}.jpg`,
      backdropPath: `/b${tmdbId}.jpg`,
      genres: ["Drama", "Krimi", "Thriller", "Mystery"],
      releaseDate: new Date("2008-01-20T00:00:00Z"),
      fetchedAt: new Date(),
    },
  });
}

async function addToList(userId: string, titleId: string, status: WatchStatus) {
  const list = await prisma.watchlist.findFirstOrThrow({ where: { userId, isDefault: true } });
  await prisma.watchlistItem.create({ data: { watchlistId: list.id, titleId, status } });
}

describe("Lieblingsserie (ohne DB)", () => {
  beforeEach(async () => {
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it("verlangt eine Session", async () => {
    expect((await request("GET", "/me/favorite-series")).statusCode).toBe(401);
  });
});

describe.skipIf(!dbReady)("Lieblingsserie (mit Test-DB)", () => {
  let alice: TestUser;

  beforeEach(async () => {
    await resetDatabase();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true }, prisma });
    await app.ready();
    alice = await register("alice");
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("bietet alle Serien der Watchlists an, bewertete und gesehene zuerst", async () => {
    const planned = await createTitle(1, "Andor");
    const watched = await createTitle(2, "Bluey");
    const rated = await createTitle(3, "Chernobyl");
    const movie = await createTitle(4, "Matrix", TitleType.MOVIE);
    await addToList(alice.id, planned.id, WatchStatus.PLANNED);
    await addToList(alice.id, watched.id, WatchStatus.WATCHED);
    await addToList(alice.id, rated.id, WatchStatus.WATCHED);
    await addToList(alice.id, movie.id, WatchStatus.WATCHED);
    await prisma.titleRating.create({ data: { userId: alice.id, titleId: rated.id, score: 9 } });

    const response = await request("GET", "/me/favorite-series", alice.token);
    expect(response.json()).toEqual({
      favorite: null,
      candidates: [
        { id: "tv-3", name: "Chernobyl", posterPath: "/p3.jpg", score: 9 },
        { id: "tv-2", name: "Bluey", posterPath: "/p2.jpg", score: null },
        { id: "tv-1", name: "Andor", posterPath: "/p1.jpg", score: null },
      ],
    });
  });

  it("speichert, zeigt und entfernt die Lieblingsserie", async () => {
    const show = await createTitle(1396, "Breaking Bad");
    await addToList(alice.id, show.id, WatchStatus.WATCHED);
    await prisma.titleRating.create({ data: { userId: alice.id, titleId: show.id, score: 10 } });

    const put = await request("PUT", "/me/favorite-series", alice.token, { titleId: "tv-1396" });
    expect(put.statusCode).toBe(200);
    expect(put.json().favorite).toEqual({
      id: "tv-1396",
      name: "Breaking Bad",
      posterPath: "/p1396.jpg",
      backdropPath: "/b1396.jpg",
      genres: ["Drama", "Krimi", "Thriller"],
      year: 2008,
      score: 10,
    });

    expect((await request("DELETE", "/me/favorite-series", alice.token)).statusCode).toBe(204);
    expect((await request("GET", "/me/favorite-series", alice.token)).json().favorite).toBeNull();
  });

  it("lehnt Filme und fremde Serien ab", async () => {
    const movie = await createTitle(4, "Matrix", TitleType.MOVIE);
    await addToList(alice.id, movie.id, WatchStatus.WATCHED);
    await createTitle(5, "Fremd");

    const notSeries = await request("PUT", "/me/favorite-series", alice.token, {
      titleId: "movie-4",
    });
    expect(notSeries.json().error.code).toBe("NOT_A_SERIES");
    const foreign = await request("PUT", "/me/favorite-series", alice.token, { titleId: "tv-5" });
    expect(foreign.statusCode).toBe(404);
  });

  it("zeigt die Lieblingsserie im Profil, die Bewertung nur mit Watchlist-Freigabe", async () => {
    const show = await createTitle(1396, "Breaking Bad");
    await addToList(alice.id, show.id, WatchStatus.WATCHED);
    await prisma.titleRating.create({ data: { userId: alice.id, titleId: show.id, score: 10 } });
    await request("PUT", "/me/favorite-series", alice.token, { titleId: "tv-1396" });
    await prisma.user.update({
      where: { id: alice.id },
      data: {
        profileVisibility: "PUBLIC",
        watchlistVisibility: "PUBLIC",
        statsVisibility: "NOBODY",
      },
    });

    const anonymous = await request("GET", "/users/alice/profile");
    expect(anonymous.json().favoriteSeries).toMatchObject({ id: "tv-1396", score: 10 });

    await prisma.user.update({ where: { id: alice.id }, data: { watchlistVisibility: "NOBODY" } });
    const hiddenScore = await request("GET", "/users/alice/profile");
    expect(hiddenScore.json().favoriteSeries).toMatchObject({ id: "tv-1396", score: null });
  });
});
