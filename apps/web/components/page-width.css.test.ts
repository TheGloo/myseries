import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

// jsdom wertet weder Media Queries noch CSS-Module aus, daher prüfen wir die Regeln im Stylesheet.
function read(file: string): string {
  return readFileSync(resolve(__dirname, file), "utf8");
}

const pages = [
  "../app/u/[username]/page.module.css",
  "../app/freunde/page.module.css",
  "../app/titles/[id]/page.module.css",
  "../app/page.module.css",
  "TitleDetail.module.css",
  "SeasonList.module.css",
  "UserProfile.module.css",
  "FriendsManager.module.css",
  "WatchlistOverview.module.css",
  "WatchlistDetail.module.css",
  "SharedWatchlist.module.css",
];

describe("Seitenbreiten im fluiden Layout", () => {
  it.each(pages)("%s begrenzt die Seite nicht mehr auf 1100px, 56rem oder 44rem", (file) => {
    expect(read(file)).not.toMatch(/max-width:\s*(1100px|56rem|44rem)/);
  });

  it.each(["../app/u/[username]/page.module.css", "../app/freunde/page.module.css"])(
    "%s setzt keine max-width auf der Seite",
    (file) => {
      expect(read(file)).not.toMatch(/\.page\s*\{[^}]*max-width/);
    },
  );

  it("Freundeslisten sind ab 1024px mehrspaltig, das Suchfeld bleibt schmal", () => {
    const css = read("FriendsManager.module.css");
    expect(css).toMatch(
      /@media \(min-width: 1024px\)\s*\{\s*\.list\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fill,/,
    );
    expect(css).toMatch(/\.searchField\s*\{[^}]*max-width:\s*40rem;/);
  });

  it("Schnellzugriff der Startseite ist auf Desktop mehrspaltig", () => {
    expect(read("../app/page.module.css")).toMatch(
      /@media \(min-width: 1024px\)\s*\{\s*\.quick\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit,/,
    );
  });

  it("Watchlist-Übersicht hat auf breiten Screens 4 bzw. 5 Spalten, das Formular bleibt schmal", () => {
    const css = read("WatchlistOverview.module.css");
    expect(css).toMatch(
      /@media \(min-width: 1600px\)\s*\{\s*\.grid\s*\{[^}]*repeat\(4, minmax\(0, 1fr\)\)/,
    );
    expect(css).toMatch(
      /@media \(min-width: 1920px\)\s*\{\s*\.grid\s*\{[^}]*repeat\(5, minmax\(0, 1fr\)\)/,
    );
    expect(css).toMatch(/^\.createForm\s*\{[^}]*max-width:\s*40rem;/m);
  });

  it("Titel-Detail: grössere Poster-Spalte ab 1440px, Inhaltsangabe max. 75ch", () => {
    const css = read("TitleDetail.module.css");
    expect(css).toMatch(
      /@media \(min-width: 1440px\)\s*\{\s*\.head\s*\{[^}]*grid-template-columns:\s*minmax\(0, 20rem\) minmax\(0, 1fr\);/,
    );
    expect(css).toMatch(/\.overview p\s*\{[^}]*max-width:\s*75ch;/);
  });

  it("Episodenliste verteilt sich ab 1024px auf mehrere Spalten", () => {
    const css = read("SeasonList.module.css");
    expect(css).toMatch(
      /@media \(min-width: 1024px\)\s*\{\s*\.episodes\s*\{[^}]*columns:\s*28rem 3;/,
    );
    expect(css).toMatch(/\.episode\s*\{[^}]*break-inside:\s*avoid;/);
  });
});
