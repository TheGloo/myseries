import { getPrisma, TitleType } from "@myseries/db";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { requireDatabaseInCi } from "../test/db.js";
import type { TmdbSeason, TmdbTvShow } from "../tmdb/index.js";
import { animeSeries } from "./anime-fixture.test-utils.js";
import { createTmdbMock, episode } from "./fixtures.test-utils.js";
import { CatalogService } from "./service.js";

/**
 * Massenspeicherung grosser Serien (MYS-55) gegen die Test-DB (DATABASE_URL, migriert).
 * In CI ist die DB Pflicht; lokal werden die Tests ohne erreichbare DB übersprungen.
 * Verwendet die echten TMDB-IDs von One Piece (37854) und JoJo (45790) mit generierten
 * Daten in Testgrösse; beide Titel werden vor und nach jedem Test gelöscht.
 */
const prisma = getPrisma();

const dbReady = await requireDatabaseInCi(prisma);

const ONE_PIECE_ID = 37854;
const JOJO_ID = 45790;
const TEST_IDS = [ONE_PIECE_ID, JOJO_ID];

async function cleanup(): Promise<void> {
  await prisma.title.deleteMany({ where: { type: TitleType.TV, tmdbId: { in: TEST_IDS } } });
}

async function storedEpisodes(tmdbId: number) {
  return prisma.episode.findMany({
    where: { season: { title: { type: TitleType.TV, tmdbId } } },
    select: { id: true, episodeNumber: true, name: true, airDate: true, season: true },
  });
}

async function events(tmdbId: number) {
  return prisma.contentEvent.findMany({
    where: { title: { type: TitleType.TV, tmdbId } },
    orderBy: { dedupeKey: "asc" },
  });
}

function episodeTotal(show: TmdbTvShow): number {
  // Doppelte Episodennummern zählen einmal (letzte gewinnt).
  return show.seasons.reduce(
    (sum, s) => sum + new Set(s.episodes.map((e) => e.episodeNumber)).size,
    0,
  );
}

function withSeason(show: TmdbTvShow, seasonNumber: number, map: (s: TmdbSeason) => TmdbSeason) {
  return {
    ...show,
    seasons: show.seasons.map((s) => (s.seasonNumber === seasonNumber ? map(s) : s)),
  };
}

describe.skipIf(!dbReady)("Katalog: Massenspeicherung grosser Serien (mit Test-DB)", () => {
  let app: FastifyInstance;
  let tmdb: ReturnType<typeof createTmdbMock>;
  let catalog: CatalogService;

  beforeEach(async () => {
    await cleanup();
    tmdb = createTmdbMock();
    app = buildApp({ tmdb, prisma, titleCacheTtlHours: 24 });
    catalog = new CatalogService({ tmdb, prisma });
  });

  afterEach(async () => {
    await app.close();
    await cleanup();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("speichert über 1000 Episoden beim Erstabruf in unter 5 s (GET /titles/tv-37854)", async () => {
    const show = animeSeries(ONE_PIECE_ID);
    const total = episodeTotal(show);
    expect(total).toBeGreaterThanOrEqual(1000);
    tmdb.getTv.mockResolvedValue(show);

    const started = performance.now();
    const response = await app.inject({ method: "GET", url: `/titles/tv-${ONE_PIECE_ID}` });
    const durationMs = performance.now() - started;
    // Nachweis für den PR (Dauer des ersten Abrufs).
    console.info(
      `[MYS-55] Erstabruf tv-${ONE_PIECE_ID} mit ${total} Episoden: ${Math.round(durationMs)} ms`,
    );

    expect(response.statusCode).toBe(200);
    expect(durationMs).toBeLessThan(5_000);
    const body = response.json();
    expect(body.seasons).toHaveLength(21);
    expect(body.seasons[0]).toMatchObject({ seasonNumber: 0, name: "Specials", airDate: null });
    expect(
      body.seasons.reduce((sum: number, s: { episodes: unknown[] }) => sum + s.episodes.length, 0),
    ).toBe(total);

    const stored = await storedEpisodes(ONE_PIECE_ID);
    expect(stored).toHaveLength(total);
    // Fehlender Name -> Platzhalter, leere air_date -> null.
    const special = (n: number) =>
      stored.find((e) => e.season.seasonNumber === 0 && e.episodeNumber === n);
    expect(special(7)).toMatchObject({ name: "Episode 7" });
    expect(special(11)).toMatchObject({ airDate: null });
    expect(stored.some((e) => e.airDate === null && e.season.seasonNumber > 0)).toBe(true);
    // Erstanlage erzeugt keine Events.
    expect(await events(ONE_PIECE_ID)).toEqual([]);
  }, 20_000);

  it("erzeugt beim zweiten Sync mit unveränderten Daten keine Events und behält die IDs", async () => {
    const show = animeSeries(ONE_PIECE_ID);
    tmdb.getTv.mockResolvedValue(show);
    await catalog.syncTitle(`tv-${ONE_PIECE_ID}`);
    const before = await storedEpisodes(ONE_PIECE_ID);

    const result = await catalog.syncTitle(`tv-${ONE_PIECE_ID}`);

    expect(result).toMatchObject({ created: false, events: {} });
    expect(await events(ONE_PIECE_ID)).toEqual([]);
    const after = await storedEpisodes(ONE_PIECE_ID);
    expect(after.map((e) => e.id).sort()).toEqual(before.map((e) => e.id).sort());
  }, 20_000);

  it("erkennt neue, verschobene und entfallene Episoden wie bisher", async () => {
    const show = animeSeries(ONE_PIECE_ID);
    tmdb.getTv.mockResolvedValue(show);
    await catalog.syncTitle(`tv-${ONE_PIECE_ID}`);
    const before = await storedEpisodes(ONE_PIECE_ID);
    const moved = before.find((e) => e.season.seasonNumber === 20 && e.episodeNumber === 2);
    const removed = before.find((e) => e.season.seasonNumber === 20 && e.episodeNumber === 3);
    expect(moved?.airDate).not.toBeNull();

    tmdb.getTv.mockResolvedValue(
      withSeason(show, 20, (s) => ({
        ...s,
        episodeCount: s.episodeCount + 1,
        episodes: [
          ...s.episodes
            .filter((e) => e.episodeNumber !== 3)
            .map((e) =>
              e.episodeNumber === 2 ? { ...e, airDate: "2030-01-02", name: "Neuer Titel" } : e,
            ),
          episode(20, 100, { airDate: "2030-02-01" }),
          episode(20, 101, { airDate: null }),
        ],
      })),
    );
    const result = await catalog.syncTitle(`tv-${ONE_PIECE_ID}`);

    expect(result.events).toEqual({ NEW_EPISODE: 2, DATE_CHANGED: 1 });
    const after = await storedEpisodes(ONE_PIECE_ID);
    expect(after).toHaveLength(before.length + 1);
    expect(after.find((e) => e.id === removed?.id)).toBeUndefined();
    // Geänderte Episode behält ihre ID (Episodenfortschritt bleibt erhalten).
    expect(after.find((e) => e.id === moved?.id)).toMatchObject({
      name: "Neuer Titel",
      airDate: new Date("2030-01-02T00:00:00.000Z"),
    });

    const stored = await events(ONE_PIECE_ID);
    const byNumber = new Map(
      after.filter((e) => e.season.seasonNumber === 20).map((e) => [e.episodeNumber, e.id]),
    );
    expect(
      stored.map((e) => [e.type, e.seasonNumber, e.episodeNumber, e.episodeId, e.seasonId]),
    ).toEqual(
      expect.arrayContaining([
        ["DATE_CHANGED", 20, 2, moved?.id, moved?.season.id],
        ["NEW_EPISODE", 20, 100, byNumber.get(100), moved?.season.id],
        ["NEW_EPISODE", 20, 101, byNumber.get(101), moved?.season.id],
      ]),
    );
    expect(stored).toHaveLength(3);

    // Erneuter Sync mit denselben Daten: keine weiteren Events.
    expect((await catalog.syncTitle(`tv-${ONE_PIECE_ID}`)).events).toEqual({});
  }, 30_000);

  it("liefert GET /titles/tv-45790 mit 200", async () => {
    tmdb.getTv.mockResolvedValue(
      animeSeries(JOJO_ID, {
        name: "JoJo's Bizarre Adventure",
        seasons: 5,
        episodesPerSeason: 38,
        specials: 6,
      }),
    );

    const response = await app.inject({ method: "GET", url: `/titles/tv-${JOJO_ID}` });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ tmdbId: JOJO_ID, name: "JoJo's Bizarre Adventure" });
    expect(response.json().seasons).toHaveLength(6);
    expect(await storedEpisodes(JOJO_ID)).toHaveLength(6 + 5 * 38);
  }, 20_000);
});
