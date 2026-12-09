import { describe, expect, it } from "vitest";
import { getPrisma, prisma, TitleType } from "./index.js";
import type { Episode, Season, Title } from "./index.js";

describe("@myseries/db", () => {
  it("liefert immer dieselbe Prisma-Client-Instanz", () => {
    expect(getPrisma()).toBe(prisma);
    expect(getPrisma()).toBe(getPrisma());
  });

  it("stellt das User-Modell bereit", () => {
    expect(typeof prisma.user.findUnique).toBe("function");
  });

  it("stellt die Katalog-Modelle Title, Season und Episode bereit", () => {
    expect(typeof prisma.title.findUnique).toBe("function");
    expect(typeof prisma.season.findUnique).toBe("function");
    expect(typeof prisma.episode.findUnique).toBe("function");
  });

  it("exportiert das Enum TitleType und die Modelltypen", () => {
    expect(TitleType).toEqual({ MOVIE: "MOVIE", TV: "TV" });

    const title: Pick<Title, "type" | "tmdbId" | "genres"> = {
      type: TitleType.TV,
      tmdbId: 1399,
      genres: ["Drama"],
    };
    const season: Pick<Season, "seasonNumber" | "episodeCount"> = {
      seasonNumber: 1,
      episodeCount: 10,
    };
    const episode: Pick<Episode, "episodeNumber" | "runtime"> = {
      episodeNumber: 1,
      runtime: null,
    };
    expect([title.type, season.seasonNumber, episode.episodeNumber]).toEqual(["TV", 1, 1]);
  });
});
