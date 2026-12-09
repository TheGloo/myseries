import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

// jsdom wertet weder Media Queries noch CSS-Module aus, daher prüfen wir die Regeln im Stylesheet.
function read(file: string): string {
  return readFileSync(resolve(__dirname, file), "utf8");
}

const files = [
  "TitleDetail.module.css",
  "WatchlistButton.module.css",
  "TitleAlertSettings.module.css",
  "ReminderField.module.css",
  "../app/titles/[id]/page.module.css",
];

describe("Titel-Detailseite: Stylesheets", () => {
  const css = read("TitleDetail.module.css");

  it("ist unter 768px einspaltig", () => {
    expect(css).toMatch(/^\.head\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/m);
  });

  it("ist ab 768px zweispaltig (Poster | Infos)", () => {
    expect(css).toMatch(
      /@media \(min-width: 768px\)\s*\{[\s\S]*\.head\s*\{[^}]*grid-template-columns:\s*minmax\(0, \d+rem\) minmax\(0, 1fr\);/,
    );
  });

  it("dunkelt das Backdrop mit dem Hintergrund-Token ab", () => {
    expect(css).toMatch(/\.backdrop::after\s*\{[^}]*var\(--color-bg\)/);
  });

  it.each(files)("%s verwendet nur Tokens für Farben (keine Hex-, rgb- oder hsl-Werte)", (file) => {
    expect(read(file)).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });
});
