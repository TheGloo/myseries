import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { THEME_BACKGROUNDS, THEMES } from "./theme";

/**
 * Prüft die Farbtokens aller Themen direkt in globals.css: Jedes Thema hat einen Block, die
 * Browserleisten-Farbe stimmt mit `--color-bg` überein und die Paare aus der Kontrasttabelle in
 * DESIGN.md erfüllen WCAG AA.
 */
const css = readFileSync(join(__dirname, "../app/globals.css"), "utf8");

function themeTokens(theme: string): Record<string, string> {
  const block = new RegExp(`\\[data-theme="${theme}"\\] \\{([^}]*)\\}`).exec(css)?.[1];
  if (!block) {
    throw new Error(`Kein Block für Thema ${theme}`);
  }
  const tokens: Record<string, string> = {};
  for (const [, name, value] of block.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6});/g)) {
    tokens[name as string] = value as string;
  }
  return tokens;
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (r as number) + 0.7152 * (g as number) + 0.0722 * (b as number);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi as number) + 0.05) / ((lo as number) + 0.05);
}

const PAIRS: [string, string, number][] = [
  ["text", "bg", 4.5],
  ["text", "surface", 4.5],
  ["text", "surface-2", 4.5],
  ["text-muted", "bg", 4.5],
  ["text-muted", "surface", 4.5],
  ["text-muted", "surface-2", 4.5],
  ["primary-contrast", "primary", 4.5],
  ["primary-contrast", "primary-hover", 4.5],
  ["accent-contrast", "accent", 4.5],
  ["accent", "bg", 4.5],
  ["accent", "surface", 4.5],
  ["accent", "surface-2", 4.5],
  ["danger", "bg", 4.5],
  ["danger", "surface", 4.5],
  ["danger-contrast", "danger", 4.5],
  ["success", "bg", 4.5],
  ["success", "surface", 4.5],
  ["border-strong", "bg", 3],
  ["border-strong", "surface", 3],
  ["border-strong", "surface-2", 3],
];

describe.each(THEMES)("Thema %s", (theme) => {
  const tokens = themeTokens(theme);

  it("hat dieselbe Hintergrundfarbe wie THEME_BACKGROUNDS", () => {
    expect(tokens.bg).toBe(THEME_BACKGROUNDS[theme]);
  });

  it("hat eine Vorschau im Umschalter", () => {
    expect(css).toContain(`--theme-preview-${theme}:`);
  });

  it.each(PAIRS)("%s auf %s erreicht mind. %s:1", (fg, bg, min) => {
    const fgColor = tokens[fg];
    const bgColor = tokens[bg];
    expect(fgColor, `--color-${fg}`).toBeDefined();
    expect(bgColor, `--color-${bg}`).toBeDefined();
    expect(contrast(fgColor as string, bgColor as string)).toBeGreaterThanOrEqual(min);
  });
});
