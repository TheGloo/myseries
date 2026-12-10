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
  username: string;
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
  const { user } = response.json<{ user: { id: string } }>();
  return { id: user.id, username, token };
}

function createTitle(tmdbId: number, type: TitleType = TitleType.MOVIE) {
  return prisma.title.create({
    data: {
      tmdbId,
      type,
      name: `Titel ${tmdbId}`,
      posterPath: `/p${tmdbId}.jpg`,
      fetchedAt: new Date(),
    },
  });
}

async function addToList(userId: string, titleId: string, status: WatchStatus) {
  const list = await prisma.watchlist.findFirstOrThrow({ where: { userId, isDefault: true } });
  return prisma.watchlistItem.create({ data: { watchlistId: list.id, titleId, status } });
}

async function befriend(a: TestUser, b: TestUser) {
  await prisma.friendship.create({
    data: {
      requesterId: a.id,
      addresseeId: b.id,
      userLowId: a.id < b.id ? a.id : b.id,
      userHighId: a.id < b.id ? b.id : a.id,
      status: "ACCEPTED",
      respondedAt: new Date(),
    },
  });
}

describe("Bewertungen (ohne DB)", () => {
  beforeEach(async () => {
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it("verlangt eine Session", async () => {
    expect((await request("GET", "/titles/movie-1/rating")).statusCode).toBe(401);
    expect(
      (await request("PUT", "/titles/movie-1/rating", undefined, { score: 4 })).statusCode,
    ).toBe(401);
    expect((await request("DELETE", "/titles/movie-1/rating")).statusCode).toBe(401);
  });
});

describe.skipIf(!dbReady)("Bewertungen (mit Test-DB)", () => {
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

  it("lässt nur Gesehenes bewerten, ändert und löscht die Bewertung", async () => {
    const movie = await createTitle(603);
    const item = await addToList(alice.id, movie.id, WatchStatus.PLANNED);

    const before = await request("GET", "/titles/movie-603/rating", alice.token);
    expect(before.json()).toEqual({ rating: null, canRate: false });
    const refused = await request("PUT", "/titles/movie-603/rating", alice.token, { score: 4 });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.code).toBe("NOT_WATCHED");

    await prisma.watchlistItem.update({ where: { id: item.id }, data: { status: "WATCHED" } });
    const saved = await request("PUT", "/titles/movie-603/rating", alice.token, { score: 4 });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().rating.score).toBe(4);

    const changed = await request("PUT", "/titles/movie-603/rating", alice.token, { score: 9 });
    expect(changed.json().rating.score).toBe(9);
    const got = await request("GET", "/titles/movie-603/rating", alice.token);
    expect(got.json()).toMatchObject({ rating: { score: 9 }, canRate: true });

    // Die Bewertung bleibt änderbar, auch wenn der Titel wieder auf «Geplant» steht.
    await prisma.watchlistItem.update({ where: { id: item.id }, data: { status: "PLANNED" } });
    const again = await request("PUT", "/titles/movie-603/rating", alice.token, { score: 3 });
    expect(again.statusCode).toBe(200);

    expect((await request("DELETE", "/titles/movie-603/rating", alice.token)).statusCode).toBe(204);
    expect((await request("GET", "/titles/movie-603/rating", alice.token)).json()).toEqual({
      rating: null,
      canRate: false,
    });
  });

  it("erlaubt Serien mit gesehenen Episoden und prüft die Eingaben", async () => {
    const show = await prisma.title.create({
      data: {
        tmdbId: 1399,
        type: TitleType.TV,
        name: "Serie",
        fetchedAt: new Date(),
        seasons: {
          create: {
            seasonNumber: 1,
            name: "Staffel 1",
            episodeCount: 1,
            episodes: { create: { episodeNumber: 1, name: "Pilot" } },
          },
        },
      },
      include: { seasons: { include: { episodes: true } } },
    });
    await prisma.episodeProgress.create({
      data: { userId: alice.id, episodeId: show.seasons[0]!.episodes[0]!.id },
    });
    const saved = await request("PUT", "/titles/tv-1399/rating", alice.token, { score: 2 });
    expect(saved.statusCode).toBe(200);

    for (const score of [0, 11, 3.5, "4"]) {
      const invalid = await request("PUT", "/titles/tv-1399/rating", alice.token, { score });
      expect(invalid.statusCode).toBe(400);
    }
    expect((await request("GET", "/titles/x/rating", alice.token)).statusCode).toBe(400);
    const unknown = await request("PUT", "/titles/movie-9/rating", alice.token, { score: 3 });
    expect(unknown.statusCode).toBe(409);
  });

  it("zeigt Bewertungen Freunden nur mit Watchlist-Freigabe", async () => {
    const movie = await createTitle(603);
    const other = await createTitle(604);
    const bob = await register("bob");
    const carla = await register("carla");
    await befriend(alice, bob);
    await befriend(alice, carla);
    for (const user of [bob, carla]) {
      await addToList(user.id, movie.id, WatchStatus.WATCHED);
      await request("PUT", "/titles/movie-603/rating", user.token, { score: 4 });
    }
    await addToList(bob.id, other.id, WatchStatus.WATCHED);
    await request("PUT", "/titles/movie-604/rating", bob.token, { score: 1 });
    await prisma.user.update({ where: { id: carla.id }, data: { watchlistVisibility: "NOBODY" } });

    const friends = await request("GET", "/titles/movie-603/friends", alice.token);
    expect(
      friends
        .json<{ friends: { user: { username: string }; score: number | null }[] }>()
        .friends.map((entry) => [entry.user.username, entry.score]),
    ).toEqual([["bob", 4]]);

    const bobRatings = await request("GET", "/users/bob/ratings", alice.token);
    expect(bobRatings.statusCode).toBe(200);
    expect(bobRatings.json()).toMatchObject({
      total: 2,
      average: 2.5,
      ratings: [
        { score: 1, title: { id: "movie-604", name: "Titel 604" } },
        { score: 4, title: { id: "movie-603" } },
      ],
    });
    expect((await request("GET", "/users/carla/ratings", alice.token)).statusCode).toBe(404);
    expect((await request("GET", "/users/bob/ratings")).statusCode).toBe(404);
    expect((await request("GET", "/users/carla/ratings", carla.token)).json().total).toBe(1);

    const lists = await request("GET", "/users/bob/watchlists", alice.token);
    const listId = lists.json<{ id: string }[]>()[0]!.id;
    const shared = await request("GET", `/users/bob/watchlists/${listId}`, alice.token);
    expect(
      shared
        .json<{ items: { titleId: string; score: number | null }[] }>()
        .items.map((entry) => [entry.titleId, entry.score]),
    ).toEqual([
      ["movie-604", 1],
      ["movie-603", 4],
    ]);

    const own = await request("GET", `/watchlists/${listId}`, bob.token);
    expect(own.json().items[1].score).toBe(4);

    const exported = await request("GET", "/me/export", bob.token);
    expect(exported.json().ratings).toHaveLength(2);
  });
});
