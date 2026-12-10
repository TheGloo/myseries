import { TitleType, WatchStatus, getPrisma } from "@myseries/db";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { getUpNext, UP_NEXT_LIMIT } from "./up-next.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

const alice = { email: "alice@example.com", username: "alice", password: "sehr-geheimes-passwort" };
const bob = { email: "bob@example.com", username: "bob", password: "noch-geheimeres-passwort" };

/** Fester Zeitpunkt für die Tests mit `getUpNext` (heute = 10.12.2026 UTC). */
const NOW = new Date("2026-12-10T15:00:00Z");
const PAST = "2026-01-05";
const TODAY = "2026-12-10";
const FUTURE = "2026-12-24";

let app: FastifyInstance;

async function register(user: typeof alice): Promise<{ token: string; userId: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/auth/register",
    headers: { origin: WEB_URL, "content-type": "application/json" },
    payload: JSON.stringify(user),
  });
  expect(response.statusCode).toBe(201);
  const token = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME)?.value ?? "";
  const { id } = await prisma.user.findUniqueOrThrow({ where: { username: user.username } });
  return { token, userId: id };
}

type Show = { titleId: string; episodes: Map<number, string[]> };

/**
 * Legt eine Serie an: je Staffelnummer eine Liste der Ausstrahlungsdaten (ISO-Datum oder `null`),
 * Episodennummern ab 1. Liefert die interne Titel-ID und die Episoden-IDs je Staffel.
 */
async function createShow(
  tmdbId: number,
  seasons: Record<number, (string | null)[]>,
  type: TitleType = TitleType.TV,
): Promise<Show> {
  const title = await prisma.title.create({
    data: {
      tmdbId,
      type,
      name: `Serie ${tmdbId}`,
      posterPath: `/poster-${tmdbId}.jpg`,
      genres: [],
      fetchedAt: new Date(),
    },
  });
  const episodes = new Map<number, string[]>();
  for (const [key, dates] of Object.entries(seasons)) {
    const seasonNumber = Number(key);
    const season = await prisma.season.create({
      data: {
        titleId: title.id,
        seasonNumber,
        name: `Staffel ${seasonNumber}`,
        episodeCount: dates.length,
        episodes: {
          create: dates.map((date, i) => ({
            episodeNumber: i + 1,
            name: `S${seasonNumber}E${i + 1}`,
            airDate: date ? new Date(`${date}T00:00:00Z`) : null,
            runtime: 45,
          })),
        },
      },
      include: { episodes: { orderBy: { episodeNumber: "asc" } } },
    });
    episodes.set(
      seasonNumber,
      season.episodes.map((episode) => episode.id),
    );
  }
  return { titleId: title.id, episodes };
}

function episode(show: Show, seasonNumber: number, episodeNumber: number): string {
  const id = show.episodes.get(seasonNumber)?.[episodeNumber - 1];
  expect(id).toBeDefined();
  return id ?? "";
}

async function addToList(
  userId: string,
  show: Show,
  status: WatchStatus,
  listName?: string,
): Promise<void> {
  const watchlist = listName
    ? await prisma.watchlist.create({ data: { userId, name: listName } })
    : await prisma.watchlist.findFirstOrThrow({ where: { userId, isDefault: true } });
  await prisma.watchlistItem.create({
    data: { watchlistId: watchlist.id, titleId: show.titleId, status },
  });
}

async function markWatched(userId: string, episodeIds: string[], watchedAt = NOW): Promise<void> {
  await prisma.episodeProgress.createMany({
    data: episodeIds.map((episodeId) => ({ userId, episodeId, watchedAt })),
  });
}

function next(items: Awaited<ReturnType<typeof getUpNext>>) {
  return items.map((item) => ({
    title: item.title.id,
    next: item.nextEpisode && `S${item.nextEpisode.seasonNumber}E${item.nextEpisode.episodeNumber}`,
    upcoming:
      item.upcomingEpisode &&
      `S${item.upcomingEpisode.seasonNumber}E${item.upcomingEpisode.episodeNumber}`,
  }));
}

describe.skipIf(!dbReady)("Weiterschauen (GET /me/progress/up-next, mit Test-DB)", () => {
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

  it("verlangt eine Session", async () => {
    const response = await app.inject({ method: "GET", url: "/me/progress/up-next" });
    expect(response.statusCode).toBe(401);
  });

  it("liefert über die Route die nächste Episode mit Titel und Fortschritt", async () => {
    const { token, userId } = await register(alice);
    const show = await createShow(1399, { 1: ["2011-04-17", "2011-04-24", "2011-05-01"] });
    await addToList(userId, show, WatchStatus.WATCHING);
    // Die Route rechnet mit der echten Uhrzeit: Die Episode gilt erst nach dem Anlegen des
    // Eintrags als gesehen, damit sie sicher die letzte Aktivität ist (nicht `updatedAt`).
    const watchedAt = new Date(Date.now() + 1000);
    await markWatched(userId, [episode(show, 1, 1)], watchedAt);

    const response = await app.inject({
      method: "GET",
      url: "/me/progress/up-next",
      cookies: { [SESSION_COOKIE_NAME]: token },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      items: [
        {
          title: {
            id: "tv-1399",
            name: "Serie 1399",
            posterPath: "/poster-1399.jpg",
            backdropPath: null,
          },
          nextEpisode: {
            id: episode(show, 1, 2),
            seasonNumber: 1,
            episodeNumber: 2,
            name: "S1E2",
            airDate: "2011-04-24T00:00:00.000Z",
            runtime: 45,
          },
          upcomingEpisode: null,
          watchedCount: 1,
          airedCount: 3,
          lastActivityAt: watchedAt.toISOString(),
          isNowWatching: false,
        },
      ],
    });
  });

  it("ist leer ohne Watchlist-Einträge", async () => {
    const { userId } = await register(alice);
    expect(await getUpNext(prisma, userId, NOW)).toEqual([]);
  });

  it("beginnt bei «Läuft» ohne Fortschritt mit der ersten Episode", async () => {
    const { userId } = await register(alice);
    const show = await createShow(1, { 1: [PAST, PAST] });
    await addToList(userId, show, WatchStatus.WATCHING);

    const items = await getUpNext(prisma, userId, NOW);
    expect(next(items)).toEqual([{ title: "tv-1", next: "S1E1", upcoming: null }]);
    expect(items[0]).toMatchObject({ watchedCount: 0, airedCount: 2 });
  });

  it("nimmt «Geplant» nur mit gesehenen Episoden auf", async () => {
    const { userId } = await register(alice);
    const planned = await createShow(1, { 1: [PAST, PAST] });
    const started = await createShow(2, { 1: [PAST, PAST] });
    await addToList(userId, planned, WatchStatus.PLANNED);
    await addToList(userId, started, WatchStatus.PLANNED);
    await markWatched(userId, [episode(started, 1, 1)]);

    expect(next(await getUpNext(prisma, userId, NOW))).toEqual([
      { title: "tv-2", next: "S1E2", upcoming: null },
    ]);
  });

  it("setzt nach der zuletzt gesehenen Episode fort und überspringt Lücken davor", async () => {
    const { userId } = await register(alice);
    const show = await createShow(1, { 1: [PAST, PAST, PAST, PAST] });
    await addToList(userId, show, WatchStatus.WATCHING);
    await markWatched(userId, [episode(show, 1, 1), episode(show, 1, 3)]);

    const items = await getUpNext(prisma, userId, NOW);
    expect(next(items)).toEqual([{ title: "tv-1", next: "S1E4", upcoming: null }]);
    expect(items[0]).toMatchObject({ watchedCount: 2, airedCount: 4 });
  });

  it("wechselt in die nächste Staffel und lässt Specials (Staffel 0) aus", async () => {
    const { userId } = await register(alice);
    const show = await createShow(1, { 0: [PAST, PAST], 1: [PAST, PAST], 2: [PAST] });
    await addToList(userId, show, WatchStatus.WATCHING);
    await markWatched(userId, [episode(show, 1, 1), episode(show, 1, 2)]);

    const items = await getUpNext(prisma, userId, NOW);
    expect(next(items)).toEqual([{ title: "tv-1", next: "S2E1", upcoming: null }]);
    expect(items[0]).toMatchObject({ watchedCount: 2, airedCount: 3 });
  });

  it("zählt eine heute ausgestrahlte Episode als ausgestrahlt", async () => {
    const { userId } = await register(alice);
    const show = await createShow(1, { 1: [PAST, TODAY] });
    await addToList(userId, show, WatchStatus.WATCHING);
    await markWatched(userId, [episode(show, 1, 1)]);

    expect(next(await getUpNext(prisma, userId, NOW))).toEqual([
      { title: "tv-1", next: "S1E2", upcoming: null },
    ]);
  });

  it("zeigt auf dem aktuellen Stand die nächste angekündigte Episode, ohne Termin nichts", async () => {
    const { userId } = await register(alice);
    const announced = await createShow(1, { 1: [PAST, FUTURE] });
    const unknown = await createShow(2, { 1: [PAST, null] });
    const finished = await createShow(3, { 1: [PAST] });
    for (const show of [announced, unknown, finished]) {
      await addToList(userId, show, WatchStatus.WATCHING);
      await markWatched(userId, [episode(show, 1, 1)]);
    }

    const items = await getUpNext(prisma, userId, NOW);
    expect(next(items)).toEqual([{ title: "tv-1", next: null, upcoming: "S1E2" }]);
    expect(items[0]?.upcomingEpisode?.airDate).toBe(`${FUTURE}T00:00:00.000Z`);
  });

  it("lässt Serien weg, die in allen Listen «Gesehen» sind, zählt Serien in mehreren Listen einmal", async () => {
    const { userId } = await register(alice);
    const done = await createShow(1, { 1: [PAST, PAST] });
    const twice = await createShow(2, { 1: [PAST, PAST] });
    await addToList(userId, done, WatchStatus.WATCHED);
    await markWatched(userId, [episode(done, 1, 1)]);
    await addToList(userId, twice, WatchStatus.WATCHED);
    await addToList(userId, twice, WatchStatus.WATCHING, "Zweite Liste");

    expect(next(await getUpNext(prisma, userId, NOW))).toEqual([
      { title: "tv-2", next: "S1E1", upcoming: null },
    ]);
  });

  it("sortiert nach letzter Aktivität, Serien ohne nächste Episode nach Termin am Schluss", async () => {
    const { userId } = await register(alice);
    const older = await createShow(1, { 1: [PAST, PAST] });
    const newer = await createShow(2, { 1: [PAST, PAST] });
    const laterDate = await createShow(3, { 1: [PAST, "2027-02-01"] });
    const soonerDate = await createShow(4, { 1: [PAST, "2027-01-01"] });
    for (const show of [older, newer, laterDate, soonerDate]) {
      await addToList(userId, show, WatchStatus.WATCHING);
    }
    await markWatched(userId, [episode(older, 1, 1)], new Date("2030-01-01T00:00:00Z"));
    await markWatched(userId, [episode(newer, 1, 1)], new Date("2031-01-01T00:00:00Z"));
    await markWatched(userId, [episode(laterDate, 1, 1), episode(soonerDate, 1, 1)]);

    expect(next(await getUpNext(prisma, userId, NOW)).map((item) => item.title)).toEqual([
      "tv-2",
      "tv-1",
      "tv-4",
      "tv-3",
    ]);
  });

  it("ignoriert Filme und den Fortschritt anderer User", async () => {
    const { userId } = await register(alice);
    const other = await register(bob);
    const movie = await createShow(10, {}, TitleType.MOVIE);
    const show = await createShow(1, { 1: [PAST, PAST] });
    await addToList(userId, movie, WatchStatus.WATCHING);
    await addToList(userId, show, WatchStatus.WATCHING);
    await markWatched(other.userId, [episode(show, 1, 1)]);

    expect(next(await getUpNext(prisma, userId, NOW))).toEqual([
      { title: "tv-1", next: "S1E1", upcoming: null },
    ]);
    expect(await getUpNext(prisma, other.userId, NOW)).toEqual([]);
  });

  it(`liefert höchstens ${UP_NEXT_LIMIT} Serien`, async () => {
    const { userId } = await register(alice);
    for (let id = 1; id <= UP_NEXT_LIMIT + 2; id += 1) {
      const show = await createShow(id, { 1: [PAST] });
      await addToList(userId, show, WatchStatus.WATCHING);
    }

    expect(await getUpNext(prisma, userId, NOW)).toHaveLength(UP_NEXT_LIMIT);
  });

  it("stellt die als «Schaue ich gerade» gewählte Serie an den Anfang", async () => {
    const { userId } = await register(alice);
    const active = await createShow(1, { 1: [PAST, PAST] });
    const pinned = await createShow(2, { 1: [PAST, FUTURE] });
    await addToList(userId, active, WatchStatus.WATCHING);
    await addToList(userId, pinned, WatchStatus.WATCHING);
    await markWatched(userId, [episode(active, 1, 1)], new Date("2031-01-01T00:00:00Z"));
    await markWatched(userId, [episode(pinned, 1, 1)]);
    await prisma.user.update({
      where: { id: userId },
      data: { nowWatchingTitleId: pinned.titleId, nowWatchingSince: NOW },
    });

    const items = await getUpNext(prisma, userId, NOW);
    expect(next(items)).toEqual([
      { title: "tv-2", next: null, upcoming: "S1E2" },
      { title: "tv-1", next: "S1E2", upcoming: null },
    ]);
    expect(items.map((item) => item.isNowWatching)).toEqual([true, false]);
  });

  it("liefert mit `titleId` eine einzelne Serie, auch wenn sie aufgeholt ist", async () => {
    const { userId } = await register(alice);
    const show = await createShow(1, { 1: [PAST, PAST] });
    await addToList(userId, show, WatchStatus.WATCHED);
    await markWatched(userId, [episode(show, 1, 1), episode(show, 1, 2)]);

    expect(await getUpNext(prisma, userId, NOW)).toEqual([]);
    const items = await getUpNext(prisma, userId, NOW, { titleId: show.titleId });
    expect(next(items)).toEqual([{ title: "tv-1", next: null, upcoming: null }]);
    expect(items[0]).toMatchObject({ watchedCount: 2, airedCount: 2 });
  });
});
