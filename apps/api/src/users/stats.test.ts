import { PrismaClient, TitleType, type Visibility, WatchStatus, getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { friendshipPair } from "../friends/visibility.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { watchedAtOnCreate, watchedAtOnStatusChange } from "../watchlists/service.js";
import { computeUserStats, isoWeekLabel, isoWeekStart } from "./stats.service.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

/** Fester Stichtag: Mittwoch, 9. Dezember 2026 (ISO-Woche 2026-W50). */
const NOW = new Date("2026-12-09T12:00:00.000Z");

const at = (iso: string) => new Date(iso);

describe("Stats-Helfer ohne DB", () => {
  it("isoWeekStart liefert den Montag 00:00 UTC", () => {
    expect(isoWeekStart(at("2026-12-09T12:00:00.000Z")).toISOString()).toBe(
      "2026-12-07T00:00:00.000Z",
    );
    expect(isoWeekStart(at("2026-12-13T23:59:59.999Z")).toISOString()).toBe(
      "2026-12-07T00:00:00.000Z",
    );
    expect(isoWeekStart(at("2026-12-07T00:00:00.000Z")).toISOString()).toBe(
      "2026-12-07T00:00:00.000Z",
    );
  });

  it("isoWeekLabel nach ISO 8601 (inkl. Jahreswechsel)", () => {
    expect(isoWeekLabel(at("2026-12-07T00:00:00.000Z"))).toBe("2026-W50");
    expect(isoWeekLabel(at("2026-09-21T00:00:00.000Z"))).toBe("2026-W39");
    expect(isoWeekLabel(at("2020-12-28T00:00:00.000Z"))).toBe("2020-W53");
    expect(isoWeekLabel(at("2024-12-30T00:00:00.000Z"))).toBe("2025-W01");
    expect(isoWeekLabel(at("2025-12-29T00:00:00.000Z"))).toBe("2026-W01");
  });

  it("watchedAt-Regeln für Anlegen und Statuswechsel", () => {
    const now = at("2026-12-09T12:00:00.000Z");
    expect(watchedAtOnCreate(WatchStatus.WATCHED, now)).toBe(now);
    expect(watchedAtOnCreate(WatchStatus.WATCHING, now)).toBeNull();
    expect(watchedAtOnCreate(undefined, now)).toBeNull();

    expect(watchedAtOnStatusChange(WatchStatus.PLANNED, WatchStatus.WATCHED, now)).toBe(now);
    expect(watchedAtOnStatusChange(WatchStatus.WATCHED, WatchStatus.WATCHING, now)).toBeNull();
    expect(watchedAtOnStatusChange(WatchStatus.WATCHED, WatchStatus.PLANNED, now)).toBeNull();
    // Kein Wechsel (auch reines Verschieben): unverändert.
    expect(watchedAtOnStatusChange(WatchStatus.WATCHED, WatchStatus.WATCHED, now)).toBeUndefined();
    expect(watchedAtOnStatusChange(WatchStatus.WATCHED, undefined, now)).toBeUndefined();
    expect(watchedAtOnStatusChange(WatchStatus.PLANNED, WatchStatus.WATCHING, now)).toBeNull();
  });
});

interface TestUser {
  id: string;
  username: string;
  session: string;
}

let tmdbCounter = 1000;

async function createTitle(data: {
  type: TitleType;
  name: string;
  runtime?: number | null;
  genres?: string[];
}) {
  tmdbCounter += 1;
  return prisma.title.create({
    data: {
      tmdbId: tmdbCounter,
      type: data.type,
      name: data.name,
      runtime: data.runtime ?? null,
      genres: data.genres ?? [],
      fetchedAt: NOW,
    },
  });
}

/** Legt eine Staffel (Standard: 1) mit Episoden (Laufzeiten) an und liefert die Episoden-IDs. */
async function createEpisodes(
  titleId: string,
  runtimes: (number | null)[],
  seasonNumber = 1,
): Promise<string[]> {
  const season = await prisma.season.create({
    data: {
      titleId,
      seasonNumber,
      name: seasonNumber === 0 ? "Specials" : `Staffel ${seasonNumber}`,
      episodeCount: runtimes.length,
    },
  });
  const ids: string[] = [];
  for (const [index, runtime] of runtimes.entries()) {
    const episode = await prisma.episode.create({
      data: { seasonId: season.id, episodeNumber: index + 1, name: `Folge ${index + 1}`, runtime },
    });
    ids.push(episode.id);
  }
  return ids;
}

async function addItem(
  watchlistId: string,
  titleId: string,
  status: WatchStatus,
  watchedAt: Date | null = null,
) {
  await prisma.watchlistItem.create({ data: { watchlistId, titleId, status, watchedAt } });
}

async function watchEpisode(userId: string, episodeId: string, watchedAt: Date) {
  await prisma.episodeProgress.create({ data: { userId, episodeId, watchedAt } });
}

async function defaultList(userId: string): Promise<string> {
  return (await prisma.watchlist.findFirstOrThrow({ where: { userId, isDefault: true } })).id;
}

describe.skipIf(!dbReady)("Stats (mit Test-DB)", () => {
  let app: FastifyInstance;
  let owner: TestUser;
  let friend: TestUser;
  let stranger: TestUser;

  function get(url: string, token?: string): Promise<LightMyRequestResponse> {
    return app.inject({
      method: "GET",
      url,
      cookies: token === undefined ? {} : { [SESSION_COOKIE_NAME]: token },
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
    const session = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)?.value;
    expect(session).toBeDefined();
    return { id: response.json().user.id, username, session: session ?? "" };
  }

  async function setPrivacy(
    user: TestUser,
    privacy: { profileVisibility?: Visibility; statsVisibility?: Visibility },
  ) {
    await prisma.user.update({ where: { id: user.id }, data: privacy });
  }

  beforeEach(async () => {
    await resetDatabase();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
    owner = await register("owner");
    friend = await register("friend");
    stranger = await register("stranger");
    await prisma.friendship.create({
      data: {
        requesterId: owner.id,
        addresseeId: friend.id,
        ...friendshipPair(owner.id, friend.id),
        status: "ACCEPTED",
        respondedAt: new Date(),
      },
    });
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  /**
   * Feste Testdaten für `owner` (Stichtag NOW, Fenster 2026-09-21 bis 2026-12-13):
   * - Alpha: Film 120 min, in zwei Listen WATCHED (11-30 und 12-08) → zählt einmal, Woche W49.
   * - Beta: Film ohne Laufzeit, WATCHED 12-01 (W49) → 0 min, watchTimeIncomplete.
   * - Gamma: Film 90 min, WATCHED 2026-06-01 → ausserhalb der 12 Wochen.
   * - Delta: Film PLANNED → zählt nicht.
   * - Serie A: WATCHING (in zwei Listen), Titel 45 min; Episoden 50, null (→ 45), 40;
   *   gesehen E1 12-08 (W50) und E2 11-24 (W48).
   * - Serie B: WATCHED, ohne Titel-Laufzeit; Episoden 30, null (→ 0); gesehen 10-05 (W41), 12-09 (W50).
   * - Serie C: WATCHING, nichts gesehen, eine Episode.
   * - stranger: eigene Einträge und Fortschritte, die nicht mitzählen dürfen.
   */
  async function seedFixture() {
    const ownerDefault = await defaultList(owner.id);
    const ownerSecond = (
      await prisma.watchlist.create({ data: { userId: owner.id, name: "Zweite" } })
    ).id;
    const strangerDefault = await defaultList(stranger.id);

    const alpha = await createTitle({
      type: TitleType.MOVIE,
      name: "Alpha",
      runtime: 120,
      genres: ["Drama", "Action"],
    });
    const beta = await createTitle({ type: TitleType.MOVIE, name: "Beta", genres: ["Comedy"] });
    const gamma = await createTitle({
      type: TitleType.MOVIE,
      name: "Gamma",
      runtime: 90,
      genres: ["Horror"],
    });
    const delta = await createTitle({
      type: TitleType.MOVIE,
      name: "Delta",
      runtime: 100,
      genres: ["Western"],
    });
    const serieA = await createTitle({
      type: TitleType.TV,
      name: "Serie A",
      runtime: 45,
      genres: ["Drama", "Comedy"],
    });
    const serieB = await createTitle({
      type: TitleType.TV,
      name: "Serie B",
      genres: ["Action", "Comedy"],
    });
    const serieC = await createTitle({
      type: TitleType.TV,
      name: "Serie C",
      genres: ["Thriller", "Crime"],
    });

    const [a1, a2, a3] = await createEpisodes(serieA.id, [50, null, 40]);
    const [b1, b2] = await createEpisodes(serieB.id, [30, null]);
    await createEpisodes(serieC.id, [null]);

    await addItem(ownerDefault, alpha.id, "WATCHED", at("2026-12-08T10:00:00.000Z"));
    await addItem(ownerSecond, alpha.id, "WATCHED", at("2026-11-30T10:00:00.000Z"));
    await addItem(ownerDefault, beta.id, "WATCHED", at("2026-12-01T18:00:00.000Z"));
    await addItem(ownerDefault, gamma.id, "WATCHED", at("2026-06-01T20:00:00.000Z"));
    await addItem(ownerDefault, delta.id, "PLANNED");
    await addItem(ownerDefault, serieA.id, "WATCHING");
    await addItem(ownerSecond, serieA.id, "WATCHING");
    await addItem(ownerDefault, serieB.id, "WATCHED", at("2026-12-09T09:00:00.000Z"));
    await addItem(ownerSecond, serieC.id, "WATCHING");

    await watchEpisode(owner.id, a1 ?? "", at("2026-12-08T20:15:00.000Z"));
    await watchEpisode(owner.id, a2 ?? "", at("2026-11-24T21:00:00.000Z"));
    await watchEpisode(owner.id, b1 ?? "", at("2026-10-05T00:00:00.000Z"));
    await watchEpisode(owner.id, b2 ?? "", at("2026-12-09T08:00:00.000Z"));

    // Daten eines anderen Users dürfen nicht mitzählen.
    await addItem(strangerDefault, delta.id, "WATCHED", at("2026-12-08T10:00:00.000Z"));
    await addItem(strangerDefault, serieC.id, "WATCHING");
    await watchEpisode(stranger.id, a3 ?? "", at("2026-12-08T10:00:00.000Z"));

    return { serieA, serieC };
  }

  describe("computeUserStats", () => {
    it("liefert exakt die erwarteten Werte für alle Felder", async () => {
      const { serieA, serieC } = await seedFixture();
      const stats = await computeUserStats(prisma, owner.id, NOW);

      const week = (weekLabel: string, weekStart: string, episodes = 0, movies = 0) => ({
        week: weekLabel,
        weekStart,
        episodes,
        movies,
      });

      expect(stats).toEqual({
        moviesWatched: 3,
        seriesWatched: 1,
        seriesStarted: 3,
        episodesWatched: 4,
        // Episoden 50 + 45 + 30 + 0, Filme 120 + 0 + 90 = 335 min = 5.58 h
        watchTimeHours: 5.6,
        watchTimeIncomplete: true,
        topGenres: [
          { genre: "Comedy", count: 3 },
          { genre: "Action", count: 2 },
          { genre: "Drama", count: 2 },
          { genre: "Crime", count: 1 },
          { genre: "Horror", count: 1 },
        ],
        activity: [
          week("2026-W39", "2026-09-21"),
          week("2026-W40", "2026-09-28"),
          week("2026-W41", "2026-10-05", 1, 0),
          week("2026-W42", "2026-10-12"),
          week("2026-W43", "2026-10-19"),
          week("2026-W44", "2026-10-26"),
          week("2026-W45", "2026-11-02"),
          week("2026-W46", "2026-11-09"),
          week("2026-W47", "2026-11-16"),
          week("2026-W48", "2026-11-23", 1, 0),
          week("2026-W49", "2026-11-30", 0, 2),
          week("2026-W50", "2026-12-07", 2, 0),
        ],
        currentlyWatching: [
          {
            titleId: `tv-${serieA.tmdbId}`,
            name: "Serie A",
            posterPath: null,
            watchedEpisodes: 2,
            totalEpisodes: 3,
            lastWatchedAt: "2026-12-08T20:15:00.000Z",
          },
          {
            titleId: `tv-${serieC.tmdbId}`,
            name: "Serie C",
            posterPath: null,
            watchedEpisodes: 0,
            totalEpisodes: 1,
            lastWatchedAt: null,
          },
        ],
      });
    });

    it("currentlyWatching zählt Specials (Staffel 0) weder gesehen noch gesamt", async () => {
      const show = await createTitle({ type: TitleType.TV, name: "Mit Specials", runtime: 30 });
      const [s1, s2] = await createEpisodes(show.id, [30, 30, 30], 0);
      const [e1] = await createEpisodes(show.id, [30, 30], 1);
      await addItem(await defaultList(owner.id), show.id, "WATCHING");
      await watchEpisode(owner.id, e1 ?? "", at("2026-12-01T20:00:00.000Z"));
      await watchEpisode(owner.id, s1 ?? "", at("2026-12-02T20:00:00.000Z"));
      await watchEpisode(owner.id, s2 ?? "", at("2026-12-03T20:00:00.000Z"));

      const stats = await computeUserStats(prisma, owner.id, NOW);

      expect(stats.currentlyWatching).toEqual([
        {
          titleId: `tv-${show.tmdbId}`,
          name: "Mit Specials",
          posterPath: null,
          watchedEpisodes: 1,
          totalEpisodes: 2,
          // Gesehene Specials zählen für «zuletzt gesehen» trotzdem.
          lastWatchedAt: "2026-12-03T20:00:00.000Z",
        },
      ]);
      // Gesehene Specials bleiben in der Gesamtstatistik.
      expect(stats.episodesWatched).toBe(3);
    });

    it("leerer User: Nullwerte und 12 lückenlose Wochen", async () => {
      const stats = await computeUserStats(prisma, friend.id, NOW);
      expect(stats).toMatchObject({
        moviesWatched: 0,
        seriesWatched: 0,
        seriesStarted: 0,
        episodesWatched: 0,
        watchTimeHours: 0,
        watchTimeIncomplete: false,
        topGenres: [],
        currentlyWatching: [],
      });
      expect(stats.activity).toHaveLength(12);
      expect(stats.activity.every((w) => w.episodes === 0 && w.movies === 0)).toBe(true);
    });

    it("Anzahl Queries ist unabhängig von der Anzahl Titel (1 vs. 30)", async () => {
      const seedTitles = async (userId: string, count: number) => {
        const listId = await defaultList(userId);
        for (let i = 0; i < count; i += 1) {
          const movie = await createTitle({
            type: TitleType.MOVIE,
            name: `Film ${i}`,
            runtime: 100,
            genres: [`Genre ${i % 7}`],
          });
          await addItem(listId, movie.id, "WATCHED", NOW);
          const show = await createTitle({ type: TitleType.TV, name: `Serie ${i}`, runtime: 30 });
          const [episode] = await createEpisodes(show.id, [30, 30]);
          await addItem(listId, show.id, "WATCHING");
          await watchEpisode(userId, episode ?? "", NOW);
        }
      };
      await seedTitles(friend.id, 1);
      await seedTitles(stranger.id, 30);

      const client = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
      let queries = 0;
      client.$on("query", () => {
        queries += 1;
      });
      try {
        await client.$connect();
        // Prisma meldet query-Events asynchron, teils erst nach dem Auflösen der Abfrage. Vor dem
        // Zählen warten, bis 50 ms lang kein Event mehr kommt, sonst landet ein spätes Event im
        // nächsten Durchlauf (z. B. 3 statt 4 und danach 5 statt 4).
        const settle = async () => {
          let seen = -1;
          while (seen !== queries) {
            seen = queries;
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
        };
        const countQueries = async (userId: string) => {
          await settle();
          const before = queries;
          const stats = await computeUserStats(client, userId, NOW);
          await settle();
          return { queries: queries - before, stats };
        };
        await countQueries(owner.id); // Aufwärmen
        const small = await countQueries(friend.id);
        const large = await countQueries(stranger.id);

        expect(small.stats.moviesWatched).toBe(1);
        expect(large.stats.moviesWatched).toBe(30);
        expect(large.stats.currentlyWatching).toHaveLength(10);
        expect(large.stats.episodesWatched).toBe(30);
        expect(small.queries).toBeGreaterThan(0);
        expect(small.queries).toBeLessThanOrEqual(4);
        expect(large.queries).toBe(small.queries);
      } finally {
        await client.$disconnect();
      }
    });
  });

  describe("GET /users/:username/stats", () => {
    async function expectNotFound(response: LightMyRequestResponse) {
      expect(response.statusCode).toBe(404);
      expect(response.json().error.code).toBe("NOT_FOUND");
    }

    it("Eigentümer: 200 mit allen Feldern, auch bei NOBODY", async () => {
      await seedFixture();
      await setPrivacy(owner, { profileVisibility: "NOBODY", statsVisibility: "NOBODY" });
      const response = await get("/users/owner/stats", owner.session);
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(Object.keys(body).sort()).toEqual(
        [
          "activity",
          "currentlyWatching",
          "episodesWatched",
          "moviesWatched",
          "seriesStarted",
          "seriesWatched",
          "topGenres",
          "watchTimeHours",
          "watchTimeIncomplete",
        ].sort(),
      );
      expect(body).toMatchObject({ moviesWatched: 3, seriesWatched: 1, episodesWatched: 4 });
      expect(body.activity).toHaveLength(12);
    });

    it("Freund: 200 bei FRIENDS; Fremder und anonym: 404", async () => {
      const asFriend = await get("/users/owner/stats", friend.session);
      expect(asFriend.statusCode).toBe(200);
      await expectNotFound(await get("/users/owner/stats", stranger.session));
      await expectNotFound(await get("/users/owner/stats"));
    });

    it("anonym und Fremder nur bei PUBLIC (Profil und Stats) 200", async () => {
      await setPrivacy(owner, { profileVisibility: "PUBLIC", statsVisibility: "PUBLIC" });
      expect((await get("/users/owner/stats")).statusCode).toBe(200);
      expect((await get("/users/owner/stats", stranger.session)).statusCode).toBe(200);
    });

    it("Stats NOBODY: 404 für alle ausser den Eigentümer", async () => {
      await setPrivacy(owner, { profileVisibility: "PUBLIC", statsVisibility: "NOBODY" });
      await expectNotFound(await get("/users/owner/stats", friend.session));
      await expectNotFound(await get("/users/owner/stats", stranger.session));
      await expectNotFound(await get("/users/owner/stats"));
      expect((await get("/users/owner/stats", owner.session)).statusCode).toBe(200);
    });

    it("Stats offen, aber Profil zu → 404", async () => {
      await setPrivacy(owner, { profileVisibility: "NOBODY", statsVisibility: "PUBLIC" });
      await expectNotFound(await get("/users/owner/stats", friend.session));
      await expectNotFound(await get("/users/owner/stats", stranger.session));
      await expectNotFound(await get("/users/owner/stats"));
    });

    it("unbekannter User → 404, Username case-insensitive", async () => {
      await expectNotFound(await get("/users/gibtesnicht/stats", friend.session));
      expect((await get("/users/OWNER/stats", friend.session)).statusCode).toBe(200);
    });
  });
});
