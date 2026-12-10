import { existsSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { APP_BACKGROUND } from "@/lib/app-meta";

import manifest from "./manifest";

const publicDir = join(__dirname, "..", "public");

describe("Web-App-Manifest", () => {
  it("beschreibt MySeries als installierbare App ab der Startseite", () => {
    const result = manifest();

    expect(result).toMatchObject({
      name: "MySeries",
      short_name: "MySeries",
      lang: "de",
      start_url: "/",
      scope: "/",
      display: "standalone",
      background_color: APP_BACKGROUND,
      theme_color: APP_BACKGROUND,
    });
  });

  it("liefert Icons in 192 und 512 px sowie ein maskierbares Icon, die es auch gibt", () => {
    const icons = manifest().icons ?? [];

    expect(icons.map((icon) => `${icon.sizes} ${icon.purpose}`)).toEqual([
      "192x192 any",
      "512x512 any",
      "512x512 maskable",
    ]);
    for (const icon of icons) {
      expect(existsSync(join(publicDir, icon.src))).toBe(true);
    }
  });

  it("nutzt Favicon und Apple-Icon nach Next-Konvention im app-Ordner", () => {
    expect(existsSync(join(__dirname, "icon.svg"))).toBe(true);
    expect(existsSync(join(__dirname, "apple-icon.png"))).toBe(true);
  });
});
