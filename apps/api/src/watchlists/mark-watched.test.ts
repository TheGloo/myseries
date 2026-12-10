import { TitleType, getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { animeSeries } from "../catalog/anime-fixture.test-utils.js";
import { createTmdbMock } from "../catalog/fixtures.test-utils.js";
import { startOfNextUtcDay } from "../progress/service.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { computeUserStats } from "../users/stats.service.js";

/**
 * MYS-73: Serie als «Gesehen» markieren hakt alle ausgestrahlten regulären Episoden ab.
 * Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
 */
const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

const dbReady = await requireDatabaseInCi(prisma);

const DAY_MS = 24 * 60 * 60 * 1000;
const ONE_PIECE_ID = 37854;

const alice = { email: "alice@example.com", username: "alice", password: "sehr-geheimes-passwort" };

describe("startOfNextUtcDay (ohne DB)", () => {
  it("liefert den Beginn des nächsten UTC-Tags", () => {
    expect(startOfNextUtcDay(new Date("2026-12-09T00:00:00.000Z")).toISOString()).toBe(
      "2026-12-10T00:00:00.000Z",
    );
    expect(startOfNextUtcDay(new Date("2026-12-09T23:59:59.999Z")).toISOString()).toBe(
      "2026-12-10T00:00:00.000Z",
    );
    expect(startOfNextUtcDay(new Date("2026-12-31T12:00:00.000Z")).toISOString()).toBe(
      "2027-01-01T00:00:00.000Z",
    );
  });
});

let tmdbCounter = 5000;

interface SeriesFixture {
  titleId: string;
  publicId: string;
  /** Ausgestrahlte reguläre Episoden (Staffel 1 und 2, inkl. Ausstrahlung heute). */
  airedIds: string[];
  /** Summe der Laufzeiten der ausgestrahlten regulären Episoden. */
  airedRuntime: number;
  futureId: string;
  undatedId: string;
  specialIds: string[];
}

/**
 * Serie mit Staffel 1 (3 Folgen) und Staffel 2 (2 ausgestrahlte, davon eine heute, 1 künftige,
 * 1 ohne airDate) sowie Staffel 0 mit 2 Specials (ausgestrahlt).
 */
async function createSeries(): Promise<SeriesFixture> {
  tmdbCounter += 1;
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const past = (days: number) => new Date(today.getTime() - days * DAY_MS);
  const title = await prisma.title.create({
    data: {
      tmdbId: tmdbCounter,
      type: TitleType.TV,
      name: `Serie ${tmdbCounter}`,
      runtime: 99,
      genres: ["Drama"],
      fetchedAt: now,
    },
  });
  const season = (seasonNumber: number, episodeCount: number) =>
    prisma.season.create({
      data: { titleId: title.id, seasonNumber, name: `Staffel ${seasonNumber}`, episodeCount },
    });
  const episode = (
    seasonId: string,
    episodeNumber: number,
    airDate: Date | null,
    runtime: number,
  ) =>
    prisma.episode.create({
      data: { seasonId, episodeNumber, name: `Folge ${episodeNumber}`, airDate, runtime },
      select: { id: true, runtime: true },
    });

  const s0 = await season(0, 2);
  const s1 = await season(1, 3);
  const s2 = await season(2, 4);
  const specials = [await episode(s0.id, 1, past(400), 10), await episode(s0.id, 2, past(300), 10)];
  const aired = [
    await episode(s1.id, 1, past(200), 40),
    await episode(s1.id, 2, past(193), 42),
    await episode(s1.id, 3, past(186), 45),
    await episode(s2.id, 1, past(7), 50),
    // Heute (UTC) ausgestrahlt: zählt als ausgestrahlt.
    await episode(s2.id, 2, today, 55),
  ];
  const future = await episode(s2.id, 3, new Date(today.getTime() + 7 * DAY_MS), 60);
  const undated = await episode(s2.id, 4, null, 60);
  return {
    titleId: title.id,
    publicId: `tv-${tmdbCounter}`,
    airedIds: aired.map((e) => e.id),
    airedRuntime: aired.reduce((sum, e) => sum + (e.runtime ?? 0), 0),
    futureId: future.id,
    undatedId: undated.id,
    specialIds: specials.map((e) => e.id),
  };
}

async function createMovie() {
  tmdbCounter += 1;
  const title = await prisma.title.create({
    data: {
      tmdbId: tmdbCounter,
      type: TitleType.MOVIE,
      name: `Film ${tmdbCounter}`,
      runtime: 120,
      genres: [],
      fetchedAt: new Date(),
    },
  });
  return { titleId: title.id, publicId: `movie-${tmdbCounter}` };
}

describe.skipIf(!dbReady)("Serie als gesehen markieren (mit Test-DB)", () => {
  let app: FastifyInstance;
  let tmdb: ReturnType<typeof createTmdbMock>;
  let token: string;
  let userId: string;

  function call(method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) {
    const headers: Record<string, string> = {};
    if (method !== "GET") {
      headers.origin = WEB_URL;
      headers["content-type"] = "application/json";
    }
    return app.inject({
      method,
      url,
      headers,
      payload: payload === undefined ? undefined : JSON.stringify(payload),
      cookies: { [SESSION_COOKIE_NAME]: token },
    });
  }

  function sessionToken(response: LightMyRequestResponse): string {
    const value = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)?.value;
    expect(value).toBeDefined();
    return value ?? "";
  }

  async function defaultListId(): Promise<string> {
    return (await prisma.watchlist.findFirstOrThrow({ where: { userId, isDefault: true } })).id;
  }

  async function createList(name: string): Promise<string> {
    const response = await call("POST", "/watchlists", { name });
    expect(response.statusCode).toBe(201);
    return response.json().watchlist.id;
  }

  async function addItem(listId: string, titleId: string, status?: string) {
    const response = await call("POST", `/watchlists/${listId}/items`, { titleId, status });
    expect(response.statusCode).toBe(201);
    return response.json().item.id as string;
  }

  async function patchStatus(listId: string, itemId: string, status: string) {
    const response = await call("PATCH", `/watchlists/${listId}/items/${itemId}`, { status });
    expect(response.statusCode).toBe(200);
    return response;
  }

  async function progress() {
    return prisma.episodeProgress.findMany({
      where: { userId },
      select: { episodeId: true, watchedAt: true },
      orderBy: { episodeId: "asc" },
    });
  }

  async function watchedIds(): Promise<string[]> {
    return (await progress()).map((row) => row.episodeId).sort();
  }

  beforeEach(async () => {
    await resetDatabase();
    tmdb = createTmdbMock();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true }, prisma, tmdb });
    await app.ready();
    const response = await app.inject({
      method: "POST",
      url: "/auth/register",
      headers: { origin: WEB_URL, "content-type": "application/json" },
      payload: JSON.stringify(alice),
    });
    expect(response.statusCode).toBe(201);
    token = sessionToken(response);
    userId = response.json().user.id;
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("POST mit WATCHED hakt alle ausgestrahlten regulären Episoden ab", async () => {
    const series = await createSeries();
    const before = Date.now();
    await addItem(await defaultListId(), series.publicId, "WATCHED");

    const rows = await progress();
    expect(rows.map((row) => row.episodeId).sort()).toEqual([...series.airedIds].sort());
    const ids = rows.map((row) => row.episodeId);
    expect(ids).not.toContain(series.futureId);
    expect(ids).not.toContain(series.undatedId);
    for (const special of series.specialIds) {
      expect(ids).not.toContain(special);
    }
    // watchedAt = Zeitpunkt der Statusänderung (gleich wie am Watchlist-Eintrag).
    const item = await prisma.watchlistItem.findFirstOrThrow({
      where: { titleId: series.titleId },
    });
    expect(item.watchedAt).not.toBeNull();
    expect(item.watchedAt?.getTime()).toBeGreaterThanOrEqual(before);
    for (const row of rows) {
      expect(row.watchedAt.getTime()).toBe(item.watchedAt?.getTime());
    }
  });

  it("PATCH auf WATCHED hakt alle ausgestrahlten regulären Episoden ab", async () => {
    const series = await createSeries();
    const listId = await defaultListId();
    const itemId = await addItem(listId, series.publicId, "PLANNED");
    expect(await progress()).toHaveLength(0);

    await patchStatus(listId, itemId, "WATCHED");
    expect(await watchedIds()).toEqual([...series.airedIds].sort());
  });

  it("vorab gesehene Episoden werden nicht dupliziert und behalten watchedAt", async () => {
    const series = await createSeries();
    const earlier = new Date("2025-01-15T20:00:00.000Z");
    const seenId = series.airedIds[1] ?? "";
    await prisma.episodeProgress.create({
      data: { userId, episodeId: seenId, watchedAt: earlier },
    });
    const listId = await defaultListId();
    const itemId = await addItem(listId, series.publicId, "WATCHING");

    await patchStatus(listId, itemId, "WATCHED");
    const rows = await progress();
    expect(rows).toHaveLength(series.airedIds.length);
    expect(rows.find((row) => row.episodeId === seenId)?.watchedAt.toISOString()).toBe(
      earlier.toISOString(),
    );
    const item = await prisma.watchlistItem.findUniqueOrThrow({ where: { id: itemId } });
    for (const row of rows.filter((r) => r.episodeId !== seenId)) {
      expect(row.watchedAt.getTime()).toBe(item.watchedAt?.getTime());
    }
  });

  it.each(["WATCHING", "PLANNED"])(
    "WATCHED → %s lässt den Fortschritt unverändert",
    async (next) => {
      const series = await createSeries();
      const listId = await defaultListId();
      const itemId = await addItem(listId, series.publicId, "WATCHED");
      const before = await progress();
      expect(before).toHaveLength(series.airedIds.length);

      await patchStatus(listId, itemId, next);
      expect(await progress()).toEqual(before);
    },
  );

  it("PATCH WATCHED → WATCHED legt nichts neu an", async () => {
    const series = await createSeries();
    const listId = await defaultListId();
    const itemId = await addItem(listId, series.publicId, "WATCHED");
    await prisma.episodeProgress.deleteMany({ where: { userId } });

    await patchStatus(listId, itemId, "WATCHED");
    expect(await progress()).toHaveLength(0);
  });

  it("dieselbe Serie in zwei Listen: zweites Markieren ohne Fehler und Duplikate", async () => {
    const series = await createSeries();
    const first = await defaultListId();
    const second = await createList("Zweite");
    await addItem(first, series.publicId, "WATCHED");
    const before = await progress();
    const itemId = await addItem(second, series.publicId, "PLANNED");

    await patchStatus(second, itemId, "WATCHED");
    expect(await progress()).toEqual(before);
    // Auch direktes Hinzufügen mit WATCHED in einer dritten Liste bleibt fehlerfrei.
    const third = await createList("Dritte");
    await addItem(third, series.publicId, "WATCHED");
    expect(await progress()).toEqual(before);
  });

  it("Film auf WATCHED: keine Episodenfortschritte", async () => {
    const film = await createMovie();
    const listId = await defaultListId();
    await addItem(listId, film.publicId, "WATCHED");
    const itemId = await addItem(await createList("Zweite"), film.publicId, "PLANNED");
    const second = (await prisma.watchlistItem.findUniqueOrThrow({ where: { id: itemId } }))
      .watchlistId;
    await patchStatus(second, itemId, "WATCHED");
    expect(await progress()).toHaveLength(0);
  });

  it("Stats: Sehzeit und Episodenzahl entsprechen den ausgestrahlten Episoden", async () => {
    const series = await createSeries();
    const listId = await defaultListId();
    const itemId = await addItem(listId, series.publicId, "PLANNED");
    const empty = await computeUserStats(prisma, userId);
    expect(empty.episodesWatched).toBe(0);
    expect(empty.watchTimeHours).toBe(0);

    await patchStatus(listId, itemId, "WATCHED");
    const stats = await computeUserStats(prisma, userId);
    expect(stats.episodesWatched).toBe(series.airedIds.length);
    // watchTimeHours = watchTimeMinutes / 60, auf eine Nachkommastelle gerundet.
    expect(stats.watchTimeHours).toBe(Math.round(series.airedRuntime / 6) / 10);
    expect(stats.seriesWatched).toBe(1);
    // Aktivität: alle markierten Episoden in der aktuellen Woche.
    expect(stats.activity.reduce((sum, week) => sum + week.episodes, 0)).toBe(
      series.airedIds.length,
    );
    expect(stats.activity.at(-1)?.episodes).toBe(series.airedIds.length);
  });

  it("Serie mit über 1000 Episoden: alle ausgestrahlten markiert, Statuswechsel unter 2 s", async () => {
    // 24 Staffeln: Mit dem Standard (20) haben wegen fehlender air_date (jede 11. und 17. Folge)
    // nur 922 reguläre Episoden ein Ausstrahlungsdatum, mit 24 sind es 1106.
    tmdb.getTv.mockResolvedValue(animeSeries(ONE_PIECE_ID, { seasons: 24 }));
    const listId = await defaultListId();
    // Hinzufügen lädt die Serie über den Katalog (nicht Teil der Zeitmessung).
    const itemId = await addItem(listId, `tv-${ONE_PIECE_ID}`, "PLANNED");
    const expected = await prisma.episode.findMany({
      where: {
        season: { title: { type: TitleType.TV, tmdbId: ONE_PIECE_ID }, seasonNumber: { gt: 0 } },
        airDate: { not: null, lt: startOfNextUtcDay(new Date()) },
      },
      select: { id: true },
    });
    expect(expected.length).toBeGreaterThanOrEqual(1000);

    const started = performance.now();
    await patchStatus(listId, itemId, "WATCHED");
    const durationMs = performance.now() - started;
    console.info(
      `[MYS-73] Statuswechsel tv-${ONE_PIECE_ID} mit ${expected.length} Episoden: ${Math.round(durationMs)} ms`,
    );

    expect(durationMs).toBeLessThan(2_000);
    expect(await watchedIds()).toEqual(expected.map((e) => e.id).sort());
    // Erstabruf über den Katalog darf bis 5 s dauern (MYS-55): Default-Timeout von 5 s reicht nicht.
  }, 20_000);
});
