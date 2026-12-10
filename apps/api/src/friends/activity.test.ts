import { TitleType, WatchStatus, getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { ACTIVITY_SESSION_GAP_MS, type FriendActivity, groupActivity } from "./activity.js";
import { friendshipPair } from "./visibility.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

let app: FastifyInstance;

const HOUR = 60 * 60 * 1000;

describe("groupActivity", () => {
  const show = { id: "t1", type: TitleType.TV, tmdbId: 1399, name: "Show", posterPath: null };
  const movie = { id: "t2", type: TitleType.MOVIE, tmdbId: 603, name: "Film", posterPath: null };
  const users = new Map([
    ["u1", { id: "u1", username: "bob", displayName: "Bob", avatarUrl: null }],
    ["u2", { id: "u2", username: "carla", displayName: "Carla", avatarUrl: null }],
  ]);
  const base = new Date("2026-12-10T20:00:00Z").getTime();
  const at = (hoursAgo: number) => new Date(base - hoursAgo * HOUR);
  const episode = (userId: string, hoursAgo: number, seasonNumber: number, episodeNumber: number) =>
    ({
      kind: "episode",
      userId,
      title: show,
      at: at(hoursAgo),
      episode: { seasonNumber, episodeNumber, name: `E${episodeNumber}` },
    }) as const;

  it("fasst Episoden, «Gesehen» und Bewertung desselben Abends zusammen", () => {
    const items = groupActivity(
      [
        episode("u1", 2, 1, 2),
        episode("u1", 3, 1, 1),
        episode("u1", 1, 1, 3),
        { kind: "finished", userId: "u1", title: show, at: at(0.5) },
        { kind: "rated", userId: "u1", title: show, at: at(0.4), score: 9 },
      ],
      users,
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      user: { username: "bob" },
      title: { id: "tv-1399", type: "tv" },
      at: at(0.4).toISOString(),
      episodes: {
        count: 3,
        first: { seasonNumber: 1, episodeNumber: 1 },
        last: { seasonNumber: 1, episodeNumber: 3 },
      },
      finished: true,
      score: 9,
    });
  });

  it("trennt nach Freund, Titel und längeren Pausen und sortiert neu vor alt", () => {
    const gapHours = ACTIVITY_SESSION_GAP_MS / HOUR + 1;
    const items = groupActivity(
      [
        episode("u1", 0, 1, 2),
        episode("u1", gapHours, 1, 1),
        episode("u2", 1, 1, 1),
        { kind: "finished", userId: "u2", title: movie, at: at(0.5) },
        { kind: "rated", userId: "unbekannt", title: movie, at: at(0.1), score: 3 },
      ],
      users,
    );
    expect(
      items.map((item: FriendActivity) => [item.user.username, item.title.id, item.at]),
    ).toEqual([
      ["bob", "tv-1399", at(0).toISOString()],
      ["carla", "movie-603", at(0.5).toISOString()],
      ["carla", "tv-1399", at(1).toISOString()],
      ["bob", "tv-1399", at(gapHours).toISOString()],
    ]);
    expect(items[1]).toMatchObject({ episodes: null, finished: true, score: null });
  });

  it("begrenzt die Zahl der Einträge", () => {
    const events = [1, 2, 3].map(
      (n) =>
        ({
          kind: "rated",
          userId: "u1",
          title: { ...movie, id: `m${n}` },
          at: at(n),
          score: n,
        }) as const,
    );
    expect(groupActivity(events, users, 2)).toHaveLength(2);
  });
});

describe("GET /friends/activity (ohne DB)", () => {
  beforeEach(async () => {
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it("verlangt eine Session", async () => {
    const response = await app.inject({ method: "GET", url: "/friends/activity" });
    expect(response.statusCode).toBe(401);
  });
});

describe.skipIf(!dbReady)("GET /friends/activity (mit Test-DB)", () => {
  interface TestUser {
    id: string;
    token: string;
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

  function get(token: string): Promise<LightMyRequestResponse> {
    return app.inject({
      method: "GET",
      url: "/friends/activity",
      cookies: { [SESSION_COOKIE_NAME]: token },
    });
  }

  async function befriend(a: TestUser, b: TestUser) {
    await prisma.friendship.create({
      data: {
        requesterId: a.id,
        addresseeId: b.id,
        ...friendshipPair(a.id, b.id),
        status: "ACCEPTED",
        respondedAt: new Date(),
      },
    });
  }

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

  it("zeigt Episoden, «Gesehen» und Bewertungen von Freunden gemäss Freigaben", async () => {
    const alice = await register("alice");
    const bob = await register("bob");
    const carla = await register("carla");
    const dora = await register("dora");
    const erik = await register("erik");
    for (const friend of [bob, carla, dora]) {
      await befriend(alice, friend);
    }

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
            episodeCount: 2,
            episodes: {
              create: [
                { episodeNumber: 1, name: "Eins" },
                { episodeNumber: 2, name: "Zwei" },
              ],
            },
          },
        },
      },
      include: { seasons: { include: { episodes: { orderBy: { episodeNumber: "asc" } } } } },
    });
    const movie = await prisma.title.create({
      data: { tmdbId: 603, type: TitleType.MOVIE, name: "Film", fetchedAt: new Date() },
    });
    const episodes = show.seasons[0]!.episodes;
    const now = Date.now();

    // bob: alles sichtbar, zwei Episoden der Serie und Film gesehen und bewertet.
    for (const [index, ep] of episodes.entries()) {
      await prisma.episodeProgress.create({
        data: { userId: bob.id, episodeId: ep.id, watchedAt: new Date(now - (3 - index) * HOUR) },
      });
    }
    const bobList = await prisma.watchlist.findFirstOrThrow({
      where: { userId: bob.id, isDefault: true },
    });
    await prisma.watchlistItem.create({
      data: {
        watchlistId: bobList.id,
        titleId: movie.id,
        status: WatchStatus.WATCHED,
        watchedAt: new Date(now - 10 * HOUR),
      },
    });
    await prisma.titleRating.create({ data: { userId: bob.id, titleId: movie.id, score: 8 } });
    await prisma.titleRating.update({
      where: { userId_titleId: { userId: bob.id, titleId: movie.id } },
      data: { updatedAt: new Date(now - 10 * HOUR) },
    });

    // carla: Stats verborgen (Episoden nicht sichtbar), Bewertung sichtbar.
    await prisma.user.update({ where: { id: carla.id }, data: { statsVisibility: "NOBODY" } });
    await prisma.episodeProgress.create({ data: { userId: carla.id, episodeId: episodes[0]!.id } });
    await prisma.titleRating.create({ data: { userId: carla.id, titleId: show.id, score: 6 } });

    // dora: Profil verborgen; erik: kein Freund.
    await prisma.user.update({ where: { id: dora.id }, data: { profileVisibility: "NOBODY" } });
    for (const user of [dora, erik]) {
      await prisma.episodeProgress.create({
        data: { userId: user.id, episodeId: episodes[0]!.id },
      });
    }

    const response = await get(alice.token);
    expect(response.statusCode).toBe(200);
    const { items } = response.json<{ items: FriendActivity[] }>();
    expect(items.map((item) => [item.user.username, item.title.id])).toEqual([
      ["carla", "tv-1399"],
      ["bob", "tv-1399"],
      ["bob", "movie-603"],
    ]);
    expect(items[0]).toMatchObject({ episodes: null, score: 6, finished: false });
    expect(items[1]?.episodes).toMatchObject({
      count: 2,
      first: { episodeNumber: 1, name: "Eins" },
      last: { episodeNumber: 2, name: "Zwei" },
    });
    expect(items[2]).toMatchObject({ finished: true, score: 8, episodes: null });
    expect(JSON.stringify(items)).not.toContain("@example.com");

    // Ohne Freunde: leer.
    expect((await get(erik.token)).json()).toEqual({ items: [] });
  });
});
