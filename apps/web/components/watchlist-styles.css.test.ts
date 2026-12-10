import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

// Stylesheets der Watchlist-Seiten: nur Tokens für Farben (beide Themen über globals.css).
const files = [
  "WatchlistOverview.module.css",
  "PosterPreview.module.css",
  "WatchlistDetail.module.css",
  "WatchlistItemMenu.module.css",
  "SharedWatchlist.module.css",
  "WatchlistStatusBadge.module.css",
  "WatchlistStatusFilter.module.css",
  "WatchlistEmptyState.module.css",
  "EpisodeProgress.module.css",
];

describe("Watchlist-Stylesheets", () => {
  it.each(files)("%s verwendet keine festen Farbwerte", (file) => {
    const css = readFileSync(resolve(__dirname, file), "utf8");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla)\(/);
  });

  it("die Übersicht nutzt 1 Spalte auf dem Handy", () => {
    const css = readFileSync(resolve(__dirname, "WatchlistOverview.module.css"), "utf8");
    expect(css).toMatch(/\.grid\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/);
  });

  it("die Filter-Chips brechen um statt horizontal zu scrollen", () => {
    const css = readFileSync(resolve(__dirname, "WatchlistStatusFilter.module.css"), "utf8");
    expect(css).toMatch(/\.list\s*\{[^}]*flex-wrap:\s*wrap;/);
  });
});
