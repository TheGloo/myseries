import { describe, expect, it } from "vitest";

import {
  activityAction,
  activityDay,
  episodeSpan,
  type FriendActivity,
  readActivity,
} from "./friends-activity";

const base: FriendActivity = {
  id: "a",
  user: { id: "u", username: "anna", displayName: "Anna", avatarUrl: null },
  title: { id: "tv-1", type: "tv", name: "Serie", posterPath: null },
  at: "2026-12-10T19:00:00.000Z",
  episodes: null,
  finished: false,
  score: null,
};
const ep = (seasonNumber: number, episodeNumber: number, name = "Name") => ({
  seasonNumber,
  episodeNumber,
  name,
});

describe("friends-activity", () => {
  it("beschreibt die Tätigkeit", () => {
    const one = { count: 1, first: ep(1, 3), last: ep(1, 3) };
    expect(activityAction({ ...base, episodes: one })).toBe("hat eine Folge geschaut");
    expect(
      activityAction({
        ...base,
        episodes: { count: 4, first: ep(1, 1), last: ep(1, 4) },
        finished: true,
        score: 8,
      }),
    ).toBe("hat 4 Folgen geschaut, die Serie abgeschlossen und bewertet");
    expect(activityAction({ ...base, finished: true })).toBe("hat die Serie fertig geschaut");
    expect(
      activityAction({ ...base, title: { ...base.title, type: "movie" }, finished: true }),
    ).toBe("hat den Film gesehen");
    expect(activityAction({ ...base, score: 5 })).toBe("hat bewertet");
  });

  it("fasst die Episoden kurz zusammen", () => {
    expect(episodeSpan(base)).toBeNull();
    expect(
      episodeSpan({
        ...base,
        episodes: { count: 1, first: ep(2, 5, "Plan"), last: ep(2, 5, "Plan") },
      }),
    ).toBe("S2 · E5 · Plan");
    expect(episodeSpan({ ...base, episodes: { count: 3, first: ep(1, 1), last: ep(1, 3) } })).toBe(
      "S1 · E1–E3",
    );
    expect(episodeSpan({ ...base, episodes: { count: 4, first: ep(1, 8), last: ep(2, 2) } })).toBe(
      "S1 · E8 bis S2 · E2",
    );
  });

  it("benennt Tage relativ", () => {
    const now = new Date(2026, 11, 10, 21, 0);
    expect(activityDay(new Date(2026, 11, 10, 8, 0).toISOString(), now)).toBe("Heute");
    expect(activityDay(new Date(2026, 11, 9, 23, 0).toISOString(), now)).toBe("Gestern");
    expect(activityDay(new Date(2026, 11, 7, 20, 0).toISOString(), now)).toBe(
      "Montag, 7. Dezember",
    );
  });

  it("verwirft unbrauchbare Einträge", () => {
    expect(readActivity(null)).toBeNull();
    expect(readActivity({ ...base, at: "kein Datum" })).toBeNull();
    expect(readActivity(base)).toBeNull();
    expect(readActivity({ ...base, score: 11, finished: true })).toMatchObject({ score: null });
  });
});
