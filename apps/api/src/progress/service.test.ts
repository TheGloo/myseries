import type { Prisma } from "@myseries/db";
import { describe, expect, it, vi } from "vitest";
import { markAllAiredEpisodesWatched } from "./service.js";

/** Transaktionsclient-Attrappe: nur die von der Funktion genutzten Methoden. */
function fakeTx(episodeIds: string[]) {
  const findMany = vi.fn(() => Promise.resolve(episodeIds.map((id) => ({ id }))));
  const createMany = vi.fn((args: { data: unknown[] }) =>
    Promise.resolve({ count: args.data.length }),
  );
  const tx = {
    episode: { findMany },
    episodeProgress: { createMany },
  } as unknown as Prisma.TransactionClient;
  return { tx, findMany, createMany };
}

describe("markAllAiredEpisodesWatched (ohne DB)", () => {
  const watchedAt = new Date("2026-12-09T15:30:00.000Z");
  const now = new Date("2026-12-09T15:30:00.000Z");

  it("filtert auf reguläre, bis heute (UTC) ausgestrahlte Episoden", async () => {
    const { tx, findMany } = fakeTx([]);
    await markAllAiredEpisodesWatched(tx, "user-1", "title-1", watchedAt, now);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith({
      where: {
        season: { titleId: "title-1", seasonNumber: { gt: 0 } },
        airDate: { not: null, lt: new Date("2026-12-10T00:00:00.000Z") },
      },
      select: { id: true },
    });
  });

  it("ohne passende Episoden kein createMany", async () => {
    const { tx, createMany } = fakeTx([]);
    expect(await markAllAiredEpisodesWatched(tx, "user-1", "title-1", watchedAt, now)).toBe(0);
    expect(createMany).not.toHaveBeenCalled();
  });

  it("schreibt über 1000 Episoden mit genau einem createMany (skipDuplicates)", async () => {
    const ids = Array.from({ length: 1100 }, (_, index) => `ep-${index}`);
    const { tx, findMany, createMany } = fakeTx(ids);
    expect(await markAllAiredEpisodesWatched(tx, "user-1", "title-1", watchedAt, now)).toBe(1100);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(createMany).toHaveBeenCalledWith({
      data: ids.map((episodeId) => ({ userId: "user-1", episodeId, watchedAt })),
      skipDuplicates: true,
    });
  });
});
