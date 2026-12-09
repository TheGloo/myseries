import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

// jsdom wertet weder Media Queries noch CSS-Module aus, daher prüfen wir die Regeln im Stylesheet.
const css = readFileSync(resolve(__dirname, "SeasonList.module.css"), "utf8");

describe("SeasonList.module.css", () => {
  it("färbt den Fortschrittsbalken in der Akzentfarbe", () => {
    expect(css).toMatch(/::-webkit-progress-value\s*\{[^}]*var\(--color-accent\)/);
    expect(css).toMatch(/::-moz-progress-bar\s*\{[^}]*var\(--color-accent\)/);
  });

  it("gibt dem Episodenlabel unter 768px eine Trefferfläche von mind. 44px Höhe", () => {
    expect(css).toMatch(
      /@media \(max-width: 767\.98px\)\s*\{\s*\.toggle\s*\{[^}]*min-height:\s*44px;/,
    );
    // Das Label füllt die Zeile (flex-grow), daher ist es auch deutlich breiter als 44px.
    expect(css).toMatch(/\.toggle\s*\{[^}]*flex:\s*1 1/);
  });

  it("bricht lange Titel um statt horizontal zu scrollen", () => {
    expect(css).toMatch(/\.title\s*\{[^}]*overflow-wrap:\s*anywhere;/);
    expect(css).toMatch(/\.episode\s*\{[^}]*flex-wrap:\s*wrap;/);
  });

  it("verwendet nur Tokens für Farben (keine Hex- oder rgb-Werte)", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(/);
  });
});
