import { describe, expect, it } from "vitest";
import {
  detectContentEvents,
  type TrackedMovieState,
  type TrackedSeason,
  type TrackedTvState,
} from "./detect.js";

const d = (value: string) => new Date(`${value}T00:00:00.000Z`);

function movieState(overrides: Partial<TrackedMovieState> = {}): TrackedMovieState {
  return { type: "movie", theatricalReleaseDate: null, digitalReleaseDate: null, ...overrides };
}

function tvSeason(
  seasonNumber: number,
  episodes: [number, string | null][],
  overrides: Partial<TrackedSeason> = {},
): TrackedSeason {
  return {
    seasonNumber,
    airDate: d("2024-01-01"),
    episodes: episodes.map(([episodeNumber, airDate]) => ({
      episodeNumber,
      airDate: airDate ? d(airDate) : null,
    })),
    ...overrides,
  };
}

function tvState(...seasons: TrackedSeason[]): TrackedTvState {
  return { type: "tv", seasons };
}

describe("detectContentEvents", () => {
  describe("Baseline", () => {
    it("erzeugt bei Erstanlage keine Events", () => {
      expect(
        detectContentEvents(null, movieState({ theatricalReleaseDate: d("2025-01-01") })),
      ).toEqual([]);
      expect(detectContentEvents(null, tvState(tvSeason(1, [[1, "2024-01-01"]])))).toEqual([]);
    });

    it("erzeugt bei unverändertem Stand keine Events", () => {
      const movie = movieState({
        theatricalReleaseDate: d("2025-01-01"),
        digitalReleaseDate: d("2025-03-01"),
      });
      const tv = tvState(tvSeason(1, [[1, "2024-01-01"]]));

      expect(detectContentEvents(movie, { ...movie })).toEqual([]);
      expect(detectContentEvents(tv, tvState(tvSeason(1, [[1, "2024-01-01"]])))).toEqual([]);
    });
  });

  describe("Filme", () => {
    it("erkennt einen neuen Kinostart", () => {
      const events = detectContentEvents(
        movieState(),
        movieState({ theatricalReleaseDate: d("2025-07-17") }),
      );

      expect(events).toEqual([
        {
          type: "RELEASE_DATE",
          releaseKind: "THEATRICAL",
          seasonNumber: null,
          episodeNumber: null,
          eventDate: d("2025-07-17"),
          previousDate: null,
          dedupeKey: "movie:theatrical:release:2025-07-17",
        },
      ]);
    });

    it("erkennt einen neuen digitalen Termin", () => {
      const events = detectContentEvents(
        movieState({ theatricalReleaseDate: d("2025-07-17") }),
        movieState({ theatricalReleaseDate: d("2025-07-17"), digitalReleaseDate: d("2025-10-01") }),
      );

      expect(events).toEqual([
        expect.objectContaining({
          type: "RELEASE_DATE",
          releaseKind: "DIGITAL",
          eventDate: d("2025-10-01"),
          previousDate: null,
          dedupeKey: "movie:digital:release:2025-10-01",
        }),
      ]);
    });

    it("erkennt einen geänderten Filmtermin mit previousDate", () => {
      const events = detectContentEvents(
        movieState({ theatricalReleaseDate: d("2025-07-17") }),
        movieState({ theatricalReleaseDate: d("2025-08-07") }),
      );

      expect(events).toEqual([
        {
          type: "DATE_CHANGED",
          releaseKind: "THEATRICAL",
          seasonNumber: null,
          episodeNumber: null,
          eventDate: d("2025-08-07"),
          previousDate: d("2025-07-17"),
          dedupeKey: "movie:theatrical:changed:2025-07-17>2025-08-07",
        },
      ]);
    });

    it("ignoriert entfallene Termine", () => {
      expect(
        detectContentEvents(movieState({ digitalReleaseDate: d("2025-10-01") }), movieState()),
      ).toEqual([]);
    });
  });

  describe("Serien", () => {
    it("erkennt eine neue Staffel ohne zusätzliche Episoden-Events", () => {
      const before = tvState(tvSeason(1, [[1, "2024-01-01"]]));
      const after = tvState(
        tvSeason(1, [[1, "2024-01-01"]]),
        tvSeason(
          2,
          [
            [1, "2025-03-01"],
            [2, "2025-03-08"],
          ],
          { airDate: d("2025-03-01") },
        ),
      );

      expect(detectContentEvents(before, after)).toEqual([
        {
          type: "NEW_SEASON",
          releaseKind: "SEASON_AIR",
          seasonNumber: 2,
          episodeNumber: null,
          eventDate: d("2025-03-01"),
          previousDate: null,
          dedupeKey: "season:2:new",
        },
      ]);
    });

    it("erkennt eine neue Episode in einer bekannten Staffel", () => {
      const before = tvState(tvSeason(1, [[1, "2024-01-01"]]));
      const after = tvState(
        tvSeason(1, [
          [1, "2024-01-01"],
          [2, null],
        ]),
      );

      expect(detectContentEvents(before, after)).toEqual([
        {
          type: "NEW_EPISODE",
          releaseKind: "EPISODE_AIR",
          seasonNumber: 1,
          episodeNumber: 2,
          eventDate: null,
          previousDate: null,
          dedupeKey: "episode:1:2:new",
        },
      ]);
    });

    it("erkennt einen geänderten Episodentermin mit previousDate", () => {
      const before = tvState(
        tvSeason(1, [
          [1, "2024-01-01"],
          [2, "2024-01-08"],
        ]),
      );
      const after = tvState(
        tvSeason(1, [
          [1, "2024-01-01"],
          [2, "2024-01-15"],
        ]),
      );

      expect(detectContentEvents(before, after)).toEqual([
        {
          type: "DATE_CHANGED",
          releaseKind: "EPISODE_AIR",
          seasonNumber: 1,
          episodeNumber: 2,
          eventDate: d("2024-01-15"),
          previousDate: d("2024-01-08"),
          dedupeKey: "episode:1:2:changed:2024-01-08>2024-01-15",
        },
      ]);
    });

    it("erkennt einen erstmals bekannten Episoden- und Staffeltermin", () => {
      const before = tvState(tvSeason(2, [[1, null]], { airDate: null }));
      const after = tvState(tvSeason(2, [[1, "2025-03-01"]], { airDate: d("2025-03-01") }));

      expect(detectContentEvents(before, after)).toEqual([
        expect.objectContaining({
          type: "RELEASE_DATE",
          releaseKind: "SEASON_AIR",
          seasonNumber: 2,
          episodeNumber: null,
          dedupeKey: "season:2:release:2025-03-01",
        }),
        expect.objectContaining({
          type: "RELEASE_DATE",
          releaseKind: "EPISODE_AIR",
          seasonNumber: 2,
          episodeNumber: 1,
          eventDate: d("2025-03-01"),
          dedupeKey: "episode:2:1:release:2025-03-01",
        }),
      ]);
    });

    it("ignoriert Specials (Staffel 0)", () => {
      const before = tvState(tvSeason(1, [[1, "2024-01-01"]]));
      const after = tvState(tvSeason(0, [[1, "2024-12-24"]]), tvSeason(1, [[1, "2024-01-01"]]));

      expect(detectContentEvents(before, after)).toEqual([]);
    });

    it("vergleicht keine Episoden, wenn die Staffeldetails nicht geladen wurden", () => {
      const before = tvState(tvSeason(1, [[1, "2024-01-01"]]));
      const after = tvState(tvSeason(1, [], { episodesLoaded: false }));

      expect(detectContentEvents(before, after)).toEqual([]);
    });

    it("liefert für dieselbe Änderung denselben dedupeKey", () => {
      const before = tvState(tvSeason(1, [[1, "2024-01-01"]]));
      const after = tvState(
        tvSeason(1, [
          [1, "2024-01-01"],
          [2, "2024-01-08"],
        ]),
      );

      const first = detectContentEvents(before, after).map((e) => e.dedupeKey);
      const second = detectContentEvents(before, after).map((e) => e.dedupeKey);
      expect(second).toEqual(first);
    });
  });
});
