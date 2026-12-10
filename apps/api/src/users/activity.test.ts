import { TitleType, WatchStatus, getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { friendshipPair } from "../friends/visibility.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { ACTIVITY_SESSION_GAP_MS, type Activity, groupActivity } from "./activity.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

let app: FastifyInstance;

const HOUR = 60 * 60 * 1000;

describe("groupActivity", () => {
  const show = { id: "t1", type: TitleType.TV, tmdbId: 1399, name: "Show", posterPath: null };
  const movie = { id: "t2", type: TitleType.MOVIE, tmdbId: 603, name: "Film", posterPath: null };
  const base = new Date("2026-12-10T20:00:00Z").getTime();
  const at = (hoursAgo: number) => new Date(base - hoursAgo * HOUR);
  const episode = (hoursAgo: number, seasonNumber: number, episodeNumber: number) =>
    ({
      kind: "episode",
      title: show,
      at: at(hoursAgo),
      episode: { seasonNumber, episodeNumber, name: `E${episodeNumber}` },
    }) as const;

  it("fasst Episoden, «Gesehen» und Bewertung desselben Abends zusammen", () => {
    const items = groupActivity([
      episode(2, 1, 2),
      episode(3, 1, 1),
      episode(1, 1, 3),
      { kind: "finished", title: show, at: at(0.5) },
      { kind: "rated", title: show, at: at(0.4), score: 9 },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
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

  it("trennt nach Titel und längeren Pausen und sortiert neu vor alt", () => {
    const gapHours = ACTIVITY_SESSION_GAP_MS / HOUR + 1;
    const items = groupActivity([
      episode(0, 1, 2),
      episode(gapHours, 1, 1),
      { kind: "finished", title: movie, at: at(0.5) },
    ]);
    expect(items.map((item: Activity) => [item.title.id, item.at])).toEqual([
      ["tv-1399", at(0).toISOString()],
      ["movie-603", at(0.5).toISOString()],
      ["tv-1399", at(gapHours).toISOString()],
    ]);
    expect(items[1]).toMatchObject({ episodes: null, finished: true, score: null });
  });

  it("begrenzt die Zahl der Einträge", () => {
    const events = [1, 2, 3].map(
      (n) =>
        ({
          kind: "rated",
          title: { ...movie, id: `m${n}` },
          at: at(n),
          score: n,
        }) as const,
    );
    expect(groupActivity(events, 2)).toHaveLength(2);
  });
});

describe.skipIf(!dbReady)("GET /users/:username/activity (mit Test-DB)", () => {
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

  function get(username: string, token?: string): Promise<LightMyRequestResponse> {
    return app.inject({
      method: "GET",
      url: `/users/${username}/activity`,
      cookies: token === undefined ? {} : { [SESSION_COOKIE_NAME]: token },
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

  it("zeigt Episoden, «Gesehen» und Bewertungen gemäss Freigaben", async () => {
    const alice = await register("alice");
    const bob = await register("bob");
    const erik = await register("erik");
    await prisma.friendship.create({
      data: {
        requesterId: alice.id,
        addresseeId: bob.id,
        ...friendshipPair(alice.id, bob.id),
        status: "ACCEPTED",
        respondedAt: new Date(),
      },
    });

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
    const now = Date.now();
    for (const [index, ep] of show.seasons[0]!.episodes.entries()) {
      await prisma.episodeProgress.create({
        data: { userId: bob.id, episodeId: ep.id, watchedAt: new Date(now - (3 - index) * HOUR) },
      });
    }
    const list = await prisma.watchlist.findFirstOrThrow({
      where: { userId: bob.id, isDefault: true },
    });
    await prisma.watchlistItem.create({
      data: {
        watchlistId: list.id,
        titleId: movie.id,
        status: WatchStatus.WATCHED,
        watchedAt: new Date(now - 10 * HOUR),
      },
    });
    await prisma.titleRating.create({
      data: { userId: bob.id, titleId: movie.id, score: 8, updatedAt: new Date(now - 10 * HOUR) },
    });

    // Standard: Freunde sehen alles.
    const friend = await get("bob", alice.token);
    expect(friend.statusCode).toBe(200);
    const { items } = friend.json<{ items: Activity[] }>();
    expect(items.map((item) => item.title.id)).toEqual(["tv-1399", "movie-603"]);
    expect(items[0]?.episodes).toMatchObject({
      count: 2,
      first: { episodeNumber: 1, name: "Eins" },
      last: { episodeNumber: 2, name: "Zwei" },
    });
    expect(items[1]).toMatchObject({ finished: true, score: 8, episodes: null });

    // Fremde ohne Freundschaft: nichts freigegeben → 404.
    expect((await get("bob", erik.token)).statusCode).toBe(404);

    // Stats verborgen: nur noch «Gesehen» und Bewertung.
    await prisma.user.update({ where: { id: bob.id }, data: { statsVisibility: "NOBODY" } });
    const noStats = (await get("bob", alice.token)).json<{ items: Activity[] }>();
    expect(noStats.items.map((item) => item.title.id)).toEqual(["movie-603"]);

    // Watchlists ebenfalls verborgen: 404 für Freunde, der Eigentümer sieht weiterhin alles.
    await prisma.user.update({ where: { id: bob.id }, data: { watchlistVisibility: "NOBODY" } });
    expect((await get("bob", alice.token)).statusCode).toBe(404);
    const own = (await get("bob", bob.token)).json<{ items: Activity[] }>();
    expect(own.items).toHaveLength(2);
  });
});
