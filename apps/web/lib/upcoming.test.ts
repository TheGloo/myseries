import { describe, expect, it } from "vitest";

import {
  dateParts,
  describeEntry,
  episodeRange,
  groupByMonth,
  longDate,
  monthLabel,
  readUpcoming,
  relativeDay,
  type UpcomingEntry,
} from "./upcoming";

function entry(overrides: Partial<UpcomingEntry> = {}): UpcomingEntry {
  return {
    date: "2026-12-24",
    kind: "episodes",
    title: { id: "tv-1", type: "tv", name: "Dark", posterPath: null },
    seasonNumber: 2,
    episodes: [{ episodeNumber: 5, name: "Der Plan" }],
    ...overrides,
  };
}

describe("Demnächst-Formatierung", () => {
  it("formatiert Monat, Datums-Kästchen und ausgeschriebenes Datum auf Deutsch", () => {
    expect(monthLabel("2026-12-01")).toBe("Dezember 2026");
    expect(dateParts("2026-12-24")).toEqual({ weekday: "Do", day: "24", month: "Dez" });
    expect(dateParts("2027-03-01")).toEqual({ weekday: "Mo", day: "1", month: "Mär" });
    expect(longDate("2026-12-24")).toBe("Donnerstag, 24. Dezember 2026");
  });

  it("erkennt heute und morgen", () => {
    expect(relativeDay("2026-12-10", "2026-12-10")).toBe("Heute");
    expect(relativeDay("2026-12-11", "2026-12-10")).toBe("Morgen");
    expect(relativeDay("2027-01-01", "2026-12-31")).toBe("Morgen");
    expect(relativeDay("2026-12-12", "2026-12-10")).toBeNull();
  });

  it("fasst Episodennummern zusammen", () => {
    expect(episodeRange([3, 1, 2])).toBe("1–3");
    expect(episodeRange([1, 3, 5])).toBe("1, 3, 5");
    expect(episodeRange([7])).toBe("7");
    expect(episodeRange([])).toBe("");
  });

  it("beschreibt Episoden, Kinostart, digitalen Termin und Erscheinen", () => {
    expect(describeEntry(entry())).toBe("Staffel 2, Episode 5: Der Plan");
    expect(
      describeEntry(
        entry({
          episodes: [1, 2, 3].map((n) => ({ episodeNumber: n, name: `E${n}` })),
        }),
      ),
    ).toBe("Staffel 2, Episoden 1–3 (3 Episoden)");
    const movie = { title: { ...entry().title, type: "movie" as const }, seasonNumber: null };
    expect(describeEntry(entry({ ...movie, kind: "theatrical", episodes: [] }))).toBe("Kinostart");
    expect(describeEntry(entry({ ...movie, kind: "digital", episodes: [] }))).toBe(
      "Digital erhältlich (Stream, Kauf oder Miete)",
    );
    expect(describeEntry(entry({ ...movie, kind: "release", episodes: [] }))).toBe("Erscheint");
  });

  it("gruppiert nach Monat und behält die Reihenfolge", () => {
    const groups = groupByMonth([
      entry({ date: "2026-12-24" }),
      entry({ date: "2026-12-31" }),
      entry({ date: "2027-01-02" }),
    ]);
    expect(groups.map((group) => [group.month, group.entries.length])).toEqual([
      ["2026-12", 2],
      ["2027-01", 1],
    ]);
  });

  it("prüft die API-Antwort", () => {
    expect(readUpcoming({ from: "2026-12-10", until: "2027-12-09", entries: [] })).toEqual({
      from: "2026-12-10",
      until: "2027-12-09",
      entries: [],
    });
    expect(readUpcoming({ entries: [] })).toBeUndefined();
    expect(readUpcoming(null)).toBeUndefined();
  });
});
