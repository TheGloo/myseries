import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

// jsdom wertet weder Media Queries noch CSS-Module aus, daher prüfen wir die Regeln im Stylesheet.
const css = readFileSync(resolve(__dirname, "PosterGrid.module.css"), "utf8");

function columnsByBreakpoint(): Map<number, number> {
  const result = new Map<number, number>();
  const base = /^\.grid\s*\{[^}]*grid-template-columns:\s*repeat\((\d+),/m.exec(css);
  if (base?.[1]) result.set(0, Number(base[1]));
  const media =
    /@media \(min-width: (\d+)px\)\s*\{\s*\.grid\s*\{[^}]*grid-template-columns:\s*repeat\((\d+),/g;
  for (const match of css.matchAll(media)) {
    result.set(Number(match[1]), Number(match[2]));
  }
  return result;
}

describe("PosterGrid.module.css", () => {
  it("steigert die Spalten von 2 (Handy) bis 8 (1920px) an den Breakpoints aus DESIGN.md", () => {
    expect([...columnsByBreakpoint().entries()]).toEqual([
      [0, 2],
      [480, 3],
      [768, 4],
      [1024, 5],
      [1280, 6],
      [1600, 7],
      [1920, 8],
    ]);
  });

  it("zeigt Poster im Seitenverhältnis 2:3", () => {
    expect(css).toMatch(/\.poster\s*\{[^}]*aspect-ratio:\s*2\s*\/\s*3;/);
  });

  it("verzichtet bei prefers-reduced-motion auf Bewegung", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*transform:\s*none;/);
  });

  it("verwendet nur Tokens für Farben (keine Hex-Werte)", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
