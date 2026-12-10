import { describe, expect, it } from "vitest";

import { DEFAULT_THEME, resolveTheme, THEME_COOKIE, THEMES, themeCookieString } from "./theme";

describe("resolveTheme", () => {
  it("übernimmt gültige Themen", () => {
    expect(resolveTheme("bordeaux")).toBe("bordeaux");
    expect(resolveTheme("toxic")).toBe("toxic");
    expect(resolveTheme("salbei")).toBe("salbei");
  });

  it("fällt bei ungültigen Werten auf bordeaux zurück", () => {
    expect(resolveTheme("pink")).toBe("bordeaux");
    expect(resolveTheme("TOXIC")).toBe("bordeaux");
    expect(resolveTheme("toxic; Path=/")).toBe("bordeaux");
    expect(resolveTheme("__proto__")).toBe("bordeaux");
  });

  it("fällt bei leeren Werten auf bordeaux zurück", () => {
    expect(resolveTheme("")).toBe("bordeaux");
    expect(resolveTheme(undefined)).toBe("bordeaux");
    expect(resolveTheme(null)).toBe("bordeaux");
  });

  it("hat bordeaux als Standard und den Cookie-Namen theme", () => {
    expect(DEFAULT_THEME).toBe("bordeaux");
    expect(THEMES).toHaveLength(12);
    expect(THEMES.slice(0, 2)).toEqual(["bordeaux", "toxic"]);
    expect(THEME_COOKIE).toBe("theme");
  });
});

describe("themeCookieString", () => {
  it("setzt Pfad, Lebensdauer und SameSite, Secure nur bei https", () => {
    expect(themeCookieString("toxic", false)).toBe(
      "theme=toxic; Path=/; Max-Age=31536000; SameSite=Lax",
    );
    expect(themeCookieString("bordeaux", true)).toBe(
      "theme=bordeaux; Path=/; Max-Age=31536000; SameSite=Lax; Secure",
    );
  });
});
