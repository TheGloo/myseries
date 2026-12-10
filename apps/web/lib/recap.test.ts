import { describe, expect, it } from "vitest";

import {
  deltaLabel,
  formatMinutes,
  readRecap,
  readWeekParam,
  recapHeadline,
  weekNumberLabel,
  weekRangeLabel,
  type WeeklyRecap,
} from "./recap";

function recap(overrides: Partial<WeeklyRecap> = {}): WeeklyRecap {
  return {
    week: "2026-W50",
    weekStart: "2026-12-07",
    previousWeek: "2026-W49",
    nextWeek: null,
    isCurrentWeek: true,
    episodes: 0,
    movies: 0,
    minutes: 0,
    previous: { episodes: 0, movies: 0, minutes: 0 },
    days: [],
    topSeries: [],
    moviesWatched: [],
    finishedSeries: [],
    streakDays: 0,
    ...overrides,
  };
}

describe("recap", () => {
  it("liest nur gültige Wochen aus der URL", () => {
    expect(readWeekParam("2026-W50")).toBe("2026-W50");
    expect(readWeekParam(["2026-W01", "x"])).toBe("2026-W01");
    expect(readWeekParam("2026-50")).toBeNull();
    expect(readWeekParam(undefined)).toBeNull();
  });

  it("beschriftet Woche und Zeitraum", () => {
    expect(weekNumberLabel("2026-W05")).toBe("KW 5");
    expect(weekRangeLabel("2026-12-07")).toBe("7.–13. Dezember 2026");
    expect(weekRangeLabel("2026-12-28")).toBe("28. Dezember – 3. Januar 2027");
  });

  it("formatiert Sehzeit und Vergleich", () => {
    expect(formatMinutes(45)).toBe("45 Min.");
    expect(formatMinutes(120)).toBe("2 Std.");
    expect(formatMinutes(256)).toBe("4 Std. 16 Min.");
    expect(deltaLabel(5, 2)).toBe("+3 zur Vorwoche");
    expect(deltaLabel(1, 4)).toBe("−3 zur Vorwoche");
    expect(deltaLabel(2, 2)).toBe("gleich wie Vorwoche");
  });

  it("fasst die Woche in einer Zeile zusammen", () => {
    expect(recapHeadline(recap())).toMatch(/noch ruhig/);
    expect(recapHeadline(recap({ isCurrentWeek: false }))).toMatch(/nichts geschaut/);
    expect(
      recapHeadline(
        recap({
          episodes: 5,
          topSeries: [{ id: "tv-1", name: "Severance", posterPath: null, episodes: 4 }],
        }),
      ),
    ).toBe("Diese Woche gehörte Severance.");
    expect(recapHeadline(recap({ episodes: 1, movies: 3 }))).toBe("Filmwoche: 3 Filme.");
    expect(recapHeadline(recap({ episodes: 6 }))).toBe("6 Episoden in einer Woche.");
  });

  it("verwirft unerwartete Antworten und ergänzt fehlende Felder", () => {
    expect(readRecap(null)).toBeUndefined();
    expect(readRecap({ week: "2026-W50" })).toBeUndefined();
    expect(readRecap({ week: "2026-W50", weekStart: "2026-12-07", episodes: -1 })).toMatchObject({
      episodes: 0,
      days: [],
      previous: { episodes: 0, movies: 0, minutes: 0 },
      nextWeek: null,
    });
  });
});
