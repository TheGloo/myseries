import { TitleType, WatchStatus, getPrisma } from "@myseries/db";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { getWeeklyRecap, parseIsoWeek, streakLength } from "./service.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

/** Donnerstag, 10.12.2026 (KW 50, Montag = 7.12.). */
const NOW = new Date("2026-12-10T18:00:00Z");

describe("parseIsoWeek", () => {
  it("liefert den Montag der Woche", () => {
    expect(parseIsoWeek("2026-W50")?.toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(parseIsoWeek("2026-W01")?.toISOString()).toBe("2025-12-29T00:00:00.000Z");
    expect(parseIsoWeek("2026-W53")?.toISOString()).toBe("2026-12-28T00:00:00.000Z");
  });

  it("lehnt ungültige Wochen ab", () => {
    expect(parseIsoWeek("2025-W53")).toBeNull();
    expect(parseIsoWeek("2026-W00")).toBeNull();
    expect(parseIsoWeek("2026-50")).toBeNull();
  });
});

describe("streakLength", () => {
  it("zählt aufeinanderfolgende Tage bis heute", () => {
    expect(streakLength(["2026-12-10", "2026-12-09", "2026-12-08", "2026-12-06"], NOW)).toBe(3);
  });

  it("zählt ab gestern, solange heute noch nichts geschaut wurde", () => {
    expect(streakLength(["2026-12-09", "2026-12-08"], NOW)).toBe(2);
    expect(streakLength(["2026-12-08"], NOW)).toBe(0);
  });
});

describe.skipIf(!dbReady)("Wochenrückblick (mit Test-DB)", () => {
  let app: FastifyInstance;
  let userId: string;
  let token: string;

  beforeEach(async () => {
    await resetDatabase();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true }, prisma });
    await app.ready();
    const response = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { origin: WEB_URL, "content-type": "application/json" },
      payload: JSON.stringify({
        email: "alice@example.com",
        username: "alice",
        password: "sehr-geheimes-passwort",
      }),
    });
    token = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME)?.value ?? "";
    userId = response.json<{ user: { id: string } }>().user.id;
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function show(tmdbId: number, episodes: number) {
    return prisma.title.create({
      data: {
        tmdbId,
        type: TitleType.TV,
        name: `Serie ${tmdbId}`,
        fetchedAt: new Date(),
        seasons: {
          create: {
            seasonNumber: 1,
            name: "Staffel 1",
            episodeCount: episodes,
            episodes: {
              create: Array.from({ length: episodes }, (_, i) => ({
                episodeNumber: i + 1,
                name: `E${i + 1}`,
                runtime: 30,
              })),
            },
          },
        },
      },
      include: { seasons: { include: { episodes: { orderBy: { episodeNumber: "asc" } } } } },
    });
  }

  it("zählt Episoden und Filme je Tag, vergleicht mit der Vorwoche und nennt die Top-Serien", async () => {
    const a = await show(1, 5);
    const b = await show(2, 2);
    const episodesA = a.seasons[0]!.episodes;
    const episodesB = b.seasons[0]!.episodes;
    await prisma.episodeProgress.createMany({
      data: [
        { userId, episodeId: episodesA[0]!.id, watchedAt: new Date("2026-12-01T20:00:00Z") },
        { userId, episodeId: episodesA[1]!.id, watchedAt: new Date("2026-12-08T20:00:00Z") },
        { userId, episodeId: episodesA[2]!.id, watchedAt: new Date("2026-12-09T20:00:00Z") },
        { userId, episodeId: episodesA[3]!.id, watchedAt: new Date("2026-12-09T21:00:00Z") },
        { userId, episodeId: episodesB[0]!.id, watchedAt: new Date("2026-12-10T08:00:00Z") },
      ],
    });
    const movie = await prisma.title.create({
      data: {
        tmdbId: 603,
        type: TitleType.MOVIE,
        name: "Matrix",
        runtime: 136,
        fetchedAt: new Date(),
      },
    });
    const list = await prisma.watchlist.findFirstOrThrow({ where: { userId, isDefault: true } });
    await prisma.watchlistItem.create({
      data: {
        watchlistId: list.id,
        titleId: movie.id,
        status: WatchStatus.WATCHED,
        watchedAt: new Date("2026-12-07T19:00:00Z"),
      },
    });

    const recap = await getWeeklyRecap(prisma, userId, parseIsoWeek("2026-W50")!, NOW);

    expect(recap).toMatchObject({
      week: "2026-W50",
      weekStart: "2026-12-07",
      previousWeek: "2026-W49",
      nextWeek: null,
      isCurrentWeek: true,
      episodes: 4,
      movies: 1,
      minutes: 4 * 30 + 136,
      previous: { episodes: 1, movies: 0, minutes: 30 },
      topSeries: [
        { id: "tv-1", name: "Serie 1", episodes: 3 },
        { id: "tv-2", name: "Serie 2", episodes: 1 },
      ],
      moviesWatched: [{ id: "movie-603", name: "Matrix" }],
      finishedSeries: [],
      streakDays: 4,
    });
    expect(recap.days.map((day) => [day.date, day.episodes, day.movies])).toEqual([
      ["2026-12-07", 0, 1],
      ["2026-12-08", 1, 0],
      ["2026-12-09", 2, 0],
      ["2026-12-10", 1, 0],
      ["2026-12-11", 0, 0],
      ["2026-12-12", 0, 0],
      ["2026-12-13", 0, 0],
    ]);

    const last = await getWeeklyRecap(prisma, userId, parseIsoWeek("2026-W49")!, NOW);
    expect(last).toMatchObject({ episodes: 1, nextWeek: "2026-W50", isCurrentWeek: false });
  });

  it("prüft die Woche in der Route", async () => {
    const get = (query: string, withSession = true) =>
      app.inject({
        method: "GET",
        url: `/me/recap${query}`,
        cookies: withSession ? { [SESSION_COOKIE_NAME]: token } : {},
      });

    expect((await get("")).statusCode).toBe(200);
    expect((await get("?week=2020-W10")).json().week).toBe("2020-W10");
    expect((await get("?week=2999-W01")).statusCode).toBe(400);
    expect((await get("?week=abc")).statusCode).toBe(400);
    expect((await get("", false)).statusCode).toBe(401);
  });
});
