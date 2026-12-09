import { Visibility } from "@myseries/db";
import { describe, expect, it } from "vitest";
import {
  VISIBILITY_AREAS,
  type VisibilityArea,
  decideVisibility,
  friendshipPair,
} from "./visibility.js";

type Viewer = "selbst" | "Freund" | "eingeloggter Fremder" | "anonym";

const VIEWERS: Record<Viewer, { isSelf: boolean; isFriend: boolean; isAuthenticated: boolean }> = {
  selbst: { isSelf: true, isFriend: false, isAuthenticated: true },
  Freund: { isSelf: false, isFriend: true, isAuthenticated: true },
  "eingeloggter Fremder": { isSelf: false, isFriend: false, isAuthenticated: true },
  anonym: { isSelf: false, isFriend: false, isAuthenticated: false },
};

/** Welche Stufen ein Betrachter (ausser dem Eigentümer) erfüllt. */
const SATISFIED: Record<Viewer, readonly Visibility[]> = {
  selbst: [Visibility.NOBODY, Visibility.FRIENDS, Visibility.PUBLIC],
  Freund: [Visibility.FRIENDS, Visibility.PUBLIC],
  "eingeloggter Fremder": [Visibility.PUBLIC],
  anonym: [Visibility.PUBLIC],
};

const VALUES = [Visibility.NOBODY, Visibility.FRIENDS, Visibility.PUBLIC] as const;

function expected(
  viewer: Viewer,
  profile: Visibility,
  areaValue: Visibility,
  area: VisibilityArea,
): boolean {
  const ok = SATISFIED[viewer];
  if (area === "profile") {
    return ok.includes(profile);
  }
  return ok.includes(profile) && ok.includes(areaValue);
}

const cases = (Object.keys(VIEWERS) as Viewer[]).flatMap((viewer) =>
  VALUES.flatMap((profile) =>
    VALUES.flatMap((areaValue) =>
      VISIBILITY_AREAS.map((area) => ({
        viewer,
        profile,
        areaValue,
        area,
        result: expected(viewer, profile, areaValue, area),
      })),
    ),
  ),
);

describe("decideVisibility", () => {
  it("deckt das vollständige kartesische Produkt ab (4 × 3 × 3 × 3)", () => {
    expect(cases).toHaveLength(108);
  });

  it.each(cases)(
    "$viewer, Profil $profile, Bereich $areaValue, $area → $result",
    ({ viewer, profile, areaValue, area, result }) => {
      expect(
        decideVisibility({
          ...VIEWERS[viewer],
          profileVisibility: profile,
          areaVisibility: areaValue,
          area,
        }),
      ).toBe(result);
    },
  );

  it("Eigentümer sieht auch bei NOBODY alles", () => {
    for (const area of VISIBILITY_AREAS) {
      expect(
        decideVisibility({
          ...VIEWERS.selbst,
          profileVisibility: Visibility.NOBODY,
          areaVisibility: Visibility.NOBODY,
          area,
        }),
      ).toBe(true);
    }
  });

  it("öffentlicher Bereich bleibt verborgen, wenn das Profil nur für Freunde ist", () => {
    expect(
      decideVisibility({
        ...VIEWERS["eingeloggter Fremder"],
        profileVisibility: Visibility.FRIENDS,
        areaVisibility: Visibility.PUBLIC,
        area: "watchlists",
      }),
    ).toBe(false);
  });

  it("Bereichs-Wert wird für area profile ignoriert", () => {
    expect(
      decideVisibility({
        ...VIEWERS.Freund,
        profileVisibility: Visibility.FRIENDS,
        areaVisibility: Visibility.NOBODY,
        area: "profile",
      }),
    ).toBe(true);
  });

  it("FRIENDS verlangt eine Anmeldung, auch wenn isFriend gesetzt ist", () => {
    expect(
      decideVisibility({
        isSelf: false,
        isFriend: true,
        isAuthenticated: false,
        profileVisibility: Visibility.FRIENDS,
        areaVisibility: Visibility.FRIENDS,
        area: "profile",
      }),
    ).toBe(false);
  });
});

describe("friendshipPair", () => {
  it("sortiert die IDs unabhängig von der Reihenfolge", () => {
    expect(friendshipPair("b", "a")).toEqual({ userLowId: "a", userHighId: "b" });
    expect(friendshipPair("a", "b")).toEqual({ userLowId: "a", userHighId: "b" });
  });
});
