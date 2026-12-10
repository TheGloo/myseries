import { describe, expect, it } from "vitest";

import { hasOffers, readWatchProviders, regionName } from "./watch-providers";

const empty = { region: "CH", link: null, flatrate: [], free: [], ads: [], rent: [], buy: [] };

describe("readWatchProviders", () => {
  it("übernimmt eine gültige Antwort und verwirft unbrauchbare Anbieter", () => {
    expect(
      readWatchProviders({
        ...empty,
        link: "https://www.themoviedb.org/movie/603/watch?locale=CH",
        flatrate: [
          { id: 8, name: "Netflix", logoPath: "/n.jpg" },
          { id: 9, name: "" },
          { name: "ohne ID" },
          null,
        ],
        buy: [{ id: 3, name: "Apple TV", logoPath: "" }],
      }),
    ).toEqual({
      ...empty,
      link: "https://www.themoviedb.org/movie/603/watch?locale=CH",
      flatrate: [{ id: 8, name: "Netflix", logoPath: "/n.jpg" }],
      buy: [{ id: 3, name: "Apple TV", logoPath: null }],
    });
  });

  it("lässt nur https-Links zu", () => {
    expect(readWatchProviders({ ...empty, link: "javascript:alert(1)" })?.link).toBeNull();
  });

  it.each([null, "x", {}, { region: "CH" }, { ...empty, rent: "nein" }])(
    "liefert null für %j",
    (value) => {
      expect(readWatchProviders(value)).toBeNull();
    },
  );
});

describe("hasOffers / regionName", () => {
  it("erkennt, ob es Angebote gibt", () => {
    expect(hasOffers(empty)).toBe(false);
    expect(hasOffers({ ...empty, ads: [{ id: 1, name: "Pluto TV", logoPath: null }] })).toBe(true);
  });

  it("nennt bekannte Regionen ausgeschrieben", () => {
    expect(regionName("CH")).toBe("der Schweiz");
    expect(regionName("FR")).toBe("FR");
  });
});
