import { TitleType, WatchStatus, getPrisma } from "@myseries/db";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { getUpcoming, UPCOMING_DAYS, UPCOMING_LIMIT } from "./service.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

const alice = { email: "alice@example.com", username: "alice", password: "sehr-geheimes-passwort" };
const bob = { email: "bob@example.com", username: "bob", password: "noch-geheimeres-passwort" };

/** Heute = 10.12.2026 (Europe/Zurich). */
const NOW = new Date("2026-12-10T15:00:00Z");

let app: FastifyInstance;

function day(key: string): Date {
  return new Date(`${key}T00:00:00Z`);
}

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

/** Serie mit Staffeln: je Staffelnummer die Ausstrahlungsdaten der Episoden (ab Episode 1). */
async function createShow(tmdbId: number, seasons: Record<number, (string | null)[]>) {
  return prisma.title.create({
    data: {
      tmdbId,
      type: TitleType.TV,
      name: `Serie ${tmdbId}`,
      posterPath: `/tv-${tmdbId}.jpg`,
      genres: [],
      fetchedAt: new Date(),
      seasons: {
        create: Object.entries(seasons).map(([seasonNumber, dates]) => ({
          seasonNumber: Number(seasonNumber),
          name: `Staffel ${seasonNumber}`,
          episodeCount: dates.length,
          episodes: {
            create: dates.map((date, i) => ({
              episodeNumber: i + 1,
              name: `S${seasonNumber}E${i + 1}`,
              airDate: date ? day(date) : null,
            })),
          },
        })),
      },
    },
  });
}

async function createMovie(
  tmdbId: number,
  dates: { theatrical?: string; digital?: string; release?: string },
) {
  return prisma.title.create({
    data: {
      tmdbId,
      type: TitleType.MOVIE,
      name: `Film ${tmdbId}`,
      genres: [],
      fetchedAt: new Date(),
      theatricalReleaseDate: dates.theatrical ? day(dates.theatrical) : null,
      digitalReleaseDate: dates.digital ? day(dates.digital) : null,
      releaseDate: dates.release ? day(dates.release) : null,
    },
  });
}

async function addToList(userId: string, titleId: string, listName?: string): Promise<void> {
  const watchlist = listName
    ? await prisma.watchlist.create({ data: { userId, name: listName } })
    : await prisma.watchlist.findFirstOrThrow({ where: { userId, isDefault: true } });
  await prisma.watchlistItem.create({
    data: { watchlistId: watchlist.id, titleId, status: WatchStatus.WATCHED },
  });
}

function summary(result: Awaited<ReturnType<typeof getUpcoming>>) {
  return result.entries.map((entry) =>
    [
      entry.date,
      entry.kind,
      entry.title.id,
      entry.seasonNumber === null ? null : `S${entry.seasonNumber}`,
      entry.episodes.map((e) => e.episodeNumber).join(",") || null,
    ]
      .filter((part) => part !== null)
      .join(" "),
  );
}

describe.skipIf(!dbReady)("Demnächst (GET /me/upcoming, mit Test-DB)", () => {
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
    const response = await app.inject({ method: "GET", url: "/me/upcoming" });
    expect(response.statusCode).toBe(401);
  });

  it("liefert über die Route Zeitraum und Einträge", async () => {
    const { token, userId } = await register(alice);
    const show = await createShow(1399, { 1: ["2000-01-01", "2099-01-01"] });
    await addToList(userId, show.id);

    const response = await app.inject({
      method: "GET",
      url: "/me/upcoming",
      cookies: { [SESSION_COOKIE_NAME]: token },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.until).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // 2099 liegt ausserhalb des Zeitraums, 2000 in der Vergangenheit.
    expect(body.entries).toEqual([]);
  });

  it("liefert den Zeitraum ab heute in der Zeitzone Europe/Zurich", async () => {
    const { userId } = await register(alice);

    expect(await getUpcoming(prisma, userId, NOW)).toMatchObject({
      from: "2026-12-10",
      until: "2027-12-09",
      entries: [],
    });
    // 23:30 UTC ist in Zürich schon der nächste Tag.
    const lateEvening = await getUpcoming(prisma, userId, new Date("2026-12-10T23:30:00Z"));
    expect(lateEvening.from).toBe("2026-12-11");
  });

  it("zeigt künftige Episoden ab heute, ohne Vergangenheit, Specials und unbekannte Termine", async () => {
    const { userId } = await register(alice);
    const show = await createShow(1, {
      0: ["2026-12-20"],
      1: ["2026-12-09", "2026-12-10", "2026-12-17", null],
    });
    await addToList(userId, show.id);

    const result = await getUpcoming(prisma, userId, NOW);
    expect(summary(result)).toEqual([
      "2026-12-10 episodes tv-1 S1 2",
      "2026-12-17 episodes tv-1 S1 3",
    ]);
    expect(result.entries[0]).toMatchObject({
      title: { id: "tv-1", type: "tv", name: "Serie 1", posterPath: "/tv-1.jpg" },
      episodes: [{ episodeNumber: 2, name: "S1E2" }],
    });
  });

  it("fasst Episoden derselben Staffel am selben Tag zusammen", async () => {
    const { userId } = await register(alice);
    const show = await createShow(1, {
      2: ["2027-01-01", "2027-01-01", "2027-01-01", "2027-01-08"],
    });
    await addToList(userId, show.id);

    expect(summary(await getUpcoming(prisma, userId, NOW))).toEqual([
      "2027-01-01 episodes tv-1 S2 1,2,3",
      "2027-01-08 episodes tv-1 S2 4",
    ]);
  });

  it("zeigt bei Filmen Kinostart und digitalen Termin, sonst das Erscheinungsdatum", async () => {
    const { userId } = await register(alice);
    const both = await createMovie(1, { theatrical: "2027-02-01", digital: "2027-04-01" });
    const releaseOnly = await createMovie(2, { release: "2027-03-01" });
    const pastCinema = await createMovie(3, { theatrical: "2026-11-01", digital: "2027-01-15" });
    const ignoredRelease = await createMovie(4, {
      theatrical: "2026-11-01",
      release: "2027-05-01",
    });
    for (const movie of [both, releaseOnly, pastCinema, ignoredRelease]) {
      await addToList(userId, movie.id);
    }

    expect(summary(await getUpcoming(prisma, userId, NOW))).toEqual([
      "2027-01-15 digital movie-3",
      "2027-02-01 theatrical movie-1",
      "2027-03-01 release movie-2",
      "2027-04-01 digital movie-1",
    ]);
  });

  it(`berücksichtigt nur die nächsten ${UPCOMING_DAYS} Tage`, async () => {
    const { userId } = await register(alice);
    const show = await createShow(1, { 1: ["2027-12-09", "2027-12-10"] });
    await addToList(userId, show.id);

    expect(summary(await getUpcoming(prisma, userId, NOW))).toEqual([
      "2027-12-09 episodes tv-1 S1 1",
    ]);
  });

  it("sortiert am selben Tag Filme vor Episoden und dann nach Name", async () => {
    const { userId } = await register(alice);
    const showB = await createShow(2, { 1: ["2027-01-01"] });
    const showA = await createShow(1, { 1: ["2027-01-01"] });
    const movie = await createMovie(3, { theatrical: "2027-01-01" });
    for (const title of [showB, showA, movie]) {
      await addToList(userId, title.id);
    }

    expect(summary(await getUpcoming(prisma, userId, NOW))).toEqual([
      "2027-01-01 theatrical movie-3",
      "2027-01-01 episodes tv-1 S1 1",
      "2027-01-01 episodes tv-2 S1 1",
    ]);
  });

  it("zählt Titel in mehreren Listen einmal und ignoriert fremde Watchlists", async () => {
    const { userId } = await register(alice);
    const other = await register(bob);
    const mine = await createShow(1, { 1: ["2027-01-01"] });
    const theirs = await createShow(2, { 1: ["2027-01-01"] });
    await addToList(userId, mine.id);
    await addToList(userId, mine.id, "Zweite Liste");
    await addToList(other.userId, theirs.id);

    expect(summary(await getUpcoming(prisma, userId, NOW))).toEqual([
      "2027-01-01 episodes tv-1 S1 1",
    ]);
  });

  it(`liefert höchstens ${UPCOMING_LIMIT} Einträge, die frühesten zuerst`, async () => {
    const { userId } = await register(alice);
    const dates = Array.from({ length: UPCOMING_LIMIT + 5 }, (_, i) =>
      new Date(Date.UTC(2026, 11, 11 + i)).toISOString().slice(0, 10),
    );
    const show = await createShow(1, { 1: dates });
    await addToList(userId, show.id);

    const result = await getUpcoming(prisma, userId, NOW);
    expect(result.entries).toHaveLength(UPCOMING_LIMIT);
    expect(result.entries[0]?.date).toBe("2026-12-11");
  });
});
