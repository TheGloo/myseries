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

async function createTitle(tmdbId: number, type: TitleType = TitleType.TV) {
  return prisma.title.create({
    data: {
      tmdbId,
      type,
      name: `Titel ${tmdbId}`,
      posterPath: `/p${tmdbId}.jpg`,
      fetchedAt: new Date(),
      seasons: {
        create: {
          seasonNumber: 1,
          name: "Staffel 1",
          episodeCount: 2,
          episodes: {
            create: [
              { episodeNumber: 1, name: "Pilot", airDate: new Date("2020-01-01T00:00:00Z") },
              { episodeNumber: 2, name: "Zwei", airDate: new Date("2020-01-08T00:00:00Z") },
            ],
          },
        },
      },
    },
    include: { seasons: { include: { episodes: { orderBy: { episodeNumber: "asc" } } } } },
  });
}

async function addToList(userId: string, titleId: string, status: WatchStatus) {
  const list = await prisma.watchlist.findFirstOrThrow({ where: { userId, isDefault: true } });
  await prisma.watchlistItem.create({ data: { watchlistId: list.id, titleId, status } });
}

describe("Schaue ich gerade (ohne DB)", () => {
  beforeEach(async () => {
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it("verlangt eine Session", async () => {
    expect((await request("GET", "/me/now-watching")).statusCode).toBe(401);
    expect(
      (await request("PUT", "/me/now-watching", undefined, { titleId: "tv-1" })).statusCode,
    ).toBe(401);
  });
});

describe.skipIf(!dbReady)("Schaue ich gerade (mit Test-DB)", () => {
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

  it("bietet laufende und begonnene Serien zur Auswahl an, aber keine Filme oder gesehenen", async () => {
    const running = await createTitle(1);
    const started = await createTitle(2);
    const planned = await createTitle(3);
    const done = await createTitle(4);
    const movie = await createTitle(5, TitleType.MOVIE);
    await addToList(alice.id, running.id, WatchStatus.WATCHING);
    await addToList(alice.id, started.id, WatchStatus.PLANNED);
    await addToList(alice.id, planned.id, WatchStatus.PLANNED);
    await addToList(alice.id, done.id, WatchStatus.WATCHED);
    await addToList(alice.id, movie.id, WatchStatus.WATCHING);
    await prisma.episodeProgress.create({
      data: {
        userId: alice.id,
        episodeId: started.seasons[0]!.episodes[0]!.id,
        watchedAt: new Date(Date.now() + 60_000),
      },
    });

    const response = await request("GET", "/me/now-watching", alice.token);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      nowWatching: null,
      candidates: [
        { id: "tv-2", name: "Titel 2", posterPath: "/p2.jpg" },
        { id: "tv-1", name: "Titel 1", posterPath: "/p1.jpg" },
      ],
    });
  });

  it("speichert die Auswahl, zeigt sie mit nächster Episode und löscht sie wieder", async () => {
    const show = await createTitle(1399);
    await addToList(alice.id, show.id, WatchStatus.WATCHING);
    await prisma.episodeProgress.create({
      data: { userId: alice.id, episodeId: show.seasons[0]!.episodes[0]!.id },
    });

    const put = await request("PUT", "/me/now-watching", alice.token, { titleId: "tv-1399" });
    expect(put.statusCode).toBe(200);
    expect(put.json().nowWatching).toMatchObject({
      title: { id: "tv-1399", name: "Titel 1399" },
      nextEpisode: { seasonNumber: 1, episodeNumber: 2, name: "Zwei" },
      watchedCount: 1,
      airedCount: 2,
    });

    const got = await request("GET", "/me/now-watching", alice.token);
    expect(got.json().nowWatching.title.id).toBe("tv-1399");

    const del = await request("DELETE", "/me/now-watching", alice.token);
    expect(del.statusCode).toBe(204);
    expect((await request("GET", "/me/now-watching", alice.token)).json().nowWatching).toBeNull();
  });

  it("lehnt Filme und Serien ausserhalb der eigenen Watchlists ab", async () => {
    const movie = await createTitle(5, TitleType.MOVIE);
    await addToList(alice.id, movie.id, WatchStatus.WATCHING);
    await createTitle(6);

    const notSeries = await request("PUT", "/me/now-watching", alice.token, { titleId: "movie-5" });
    expect(notSeries.statusCode).toBe(400);
    expect(notSeries.json().error.code).toBe("NOT_A_SERIES");

    const foreign = await request("PUT", "/me/now-watching", alice.token, { titleId: "tv-6" });
    expect(foreign.statusCode).toBe(404);

    const invalid = await request("PUT", "/me/now-watching", alice.token, { titleId: "x" });
    expect(invalid.statusCode).toBe(400);
  });

  it("zeigt die Auswahl im Profil nur, wenn die Statistiken sichtbar sind", async () => {
    const show = await createTitle(1399);
    await addToList(alice.id, show.id, WatchStatus.WATCHING);
    await request("PUT", "/me/now-watching", alice.token, { titleId: "tv-1399" });
    const bob = await register("bob");

    await prisma.user.update({
      where: { id: alice.id },
      data: { profileVisibility: "PUBLIC", statsVisibility: "PUBLIC" },
    });
    const visible = await request("GET", "/users/alice/profile", bob.token);
    expect(visible.json().nowWatching.title.id).toBe("tv-1399");

    await prisma.user.update({ where: { id: alice.id }, data: { statsVisibility: "NOBODY" } });
    const hidden = await request("GET", "/users/alice/profile", bob.token);
    expect(hidden.statusCode).toBe(200);
    expect(hidden.json().nowWatching).toBeNull();

    const own = await request("GET", "/users/alice/profile", alice.token);
    expect(own.json().nowWatching.title.id).toBe("tv-1399");
  });

  it("zeigt bei «Freunde schauen gerade» nur Freunde mit Auswahl und Stats-Freigabe", async () => {
    const show = await createTitle(1399);
    const bob = await register("bob");
    const carla = await register("carla");
    const dora = await register("dora");
    const erik = await register("erik");
    for (const friend of [bob, carla, dora]) {
      await prisma.friendship.create({
        data: {
          requesterId: alice.id,
          addresseeId: friend.id,
          userLowId: alice.id < friend.id ? alice.id : friend.id,
          userHighId: alice.id < friend.id ? friend.id : alice.id,
          status: "ACCEPTED",
          respondedAt: new Date(),
        },
      });
    }
    // bob: Freund mit Auswahl; carla: Freundin, Stats verborgen; dora: ohne Auswahl;
    // erik: Auswahl, aber kein Freund.
    for (const user of [bob, carla, erik]) {
      await addToList(user.id, show.id, WatchStatus.WATCHING);
      await request("PUT", "/me/now-watching", user.token, { titleId: "tv-1399" });
    }
    await addToList(dora.id, show.id, WatchStatus.WATCHING);
    await prisma.user.update({ where: { id: carla.id }, data: { statsVisibility: "NOBODY" } });

    const response = await request("GET", "/friends/now-watching", alice.token);
    expect(response.statusCode).toBe(200);
    const { friends } = response.json<{
      friends: { user: { username: string }; nowWatching: { title: { id: string } } }[];
    }>();
    expect(friends.map((entry) => entry.user.username)).toEqual(["bob"]);
    expect(friends[0]?.nowWatching.title.id).toBe("tv-1399");
    expect(JSON.stringify(friends)).not.toContain("@example.com");
  });

  it("zeigt bei «Freunde schauen das auch» Status, Fortschritt und Freigaben", async () => {
    const show = await createTitle(1399);
    const users = {
      bob: await register("bob"),
      carla: await register("carla"),
      dora: await register("dora"),
      erik: await register("erik"),
    };
    for (const friend of [users.bob, users.carla, users.dora]) {
      await prisma.friendship.create({
        data: {
          requesterId: alice.id,
          addresseeId: friend.id,
          userLowId: alice.id < friend.id ? alice.id : friend.id,
          userHighId: alice.id < friend.id ? friend.id : alice.id,
          status: "ACCEPTED",
          respondedAt: new Date(),
        },
      });
    }
    // bob: läuft, «Schaue ich gerade», 1 Episode; carla: geplant, Stats verborgen;
    // dora: Watchlists verborgen; erik: kein Freund.
    await addToList(users.bob.id, show.id, WatchStatus.WATCHING);
    await request("PUT", "/me/now-watching", users.bob.token, { titleId: "tv-1399" });
    await prisma.episodeProgress.create({
      data: { userId: users.bob.id, episodeId: show.seasons[0]!.episodes[0]!.id },
    });
    await addToList(users.carla.id, show.id, WatchStatus.PLANNED);
    await prisma.user.update({
      where: { id: users.carla.id },
      data: { statsVisibility: "NOBODY" },
    });
    await addToList(users.dora.id, show.id, WatchStatus.WATCHED);
    await prisma.user.update({
      where: { id: users.dora.id },
      data: { watchlistVisibility: "NOBODY" },
    });
    await addToList(users.erik.id, show.id, WatchStatus.WATCHING);

    const response = await request("GET", "/titles/tv-1399/friends", alice.token);
    expect(response.statusCode).toBe(200);
    expect(
      response
        .json<{ friends: { user: { username: string } }[] }>()
        .friends.map(({ user, ...rest }) => ({ username: user.username, ...rest })),
    ).toEqual([
      { username: "bob", status: "WATCHING", isNowWatching: true, watchedEpisodes: 1, score: null },
      {
        username: "carla",
        status: "PLANNED",
        isNowWatching: false,
        watchedEpisodes: null,
        score: null,
      },
    ]);

    const unknown = await request("GET", "/titles/tv-999/friends", alice.token);
    expect(unknown.json()).toEqual({ friends: [] });
    expect((await request("GET", "/titles/x/friends", alice.token)).statusCode).toBe(400);
    expect((await request("GET", "/titles/tv-1399/friends")).statusCode).toBe(401);
  });
});
