import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

// jsdom wertet keine CSS-Module aus, daher prüfen wir die Regeln des Grundlayouts im Stylesheet.
const globals = readFileSync(resolve(__dirname, "../app/globals.css"), "utf8");
const header = readFileSync(resolve(__dirname, "SiteHeader.module.css"), "utf8");
const footer = readFileSync(resolve(__dirname, "SiteFooter.module.css"), "utf8");

function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`^${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css);
  if (!match?.[1]) throw new Error(`Regel ${selector} nicht gefunden`);
  return match[1];
}

function token(name: string): string | undefined {
  // Nur echte Deklarationen (Zeilenanfang), nicht die Erwähnungen in Kommentaren.
  return new RegExp(`^\\s*${name}:\\s*([^;]+);`, "m").exec(globals)?.[1]?.trim();
}

describe("Fluides Grundlayout", () => {
  it("deckelt die Inhaltsbreite nur auf Ultrawide-Monitoren (höchstens 2000px)", () => {
    const value = token("--content-max-width");
    expect(value).toMatch(/^\d+px$/);
    const px = Number.parseInt(value ?? "", 10);
    expect(px).toBeGreaterThan(1920);
    expect(px).toBeLessThanOrEqual(2000);
  });

  it("definiert einen fluiden seitlichen Abstand aus Abstands-Tokens", () => {
    expect(token("--page-gutter")).toMatch(
      /^clamp\(var\(--space-\d\), [\d.]+vw, var\(--space-\d\)\)$/,
    );
  });

  it.each([
    ["main", rule(globals, "main")],
    ["Kopfzeile (.bar)", rule(header, ".bar")],
    ["Fusszeile (.inner)", rule(footer, ".inner")],
  ])("%s nutzt dieselbe max-width und denselben seitlichen Abstand", (_name, body) => {
    expect(body).toMatch(/max-width:\s*var\(--content-max-width\);/);
    expect(body).toMatch(/margin:\s*0 auto;/);
    expect(body).toMatch(/padding:\s*var\(--space-\d\) var\(--page-gutter\);/);
  });

  it("definiert die Breakpoint-Tokens für grosse Bildschirme (Poster-Raster 7 und 8 Spalten)", () => {
    expect(token("--bp-2xl")).toBe("1600px");
    expect(token("--bp-3xl")).toBe("1920px");
  });

  it("verwendet in Kopf- und Fusszeile keine Hex-Werte", () => {
    expect(header).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(footer).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
