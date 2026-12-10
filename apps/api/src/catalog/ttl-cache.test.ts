import { describe, expect, it } from "vitest";
import { TtlCache } from "./ttl-cache.js";

describe("TtlCache", () => {
  it("liefert Einträge bis zum Ablauf", () => {
    let now = 0;
    const cache = new TtlCache<string>({ ttlMs: 100, maxEntries: 10, now: () => now });

    cache.set("a", "eins");
    now = 99;
    expect(cache.get("a")).toBe("eins");
    now = 100;
    expect(cache.get("a")).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it("verwirft bei voller Kapazität den ältesten Eintrag", () => {
    const cache = new TtlCache<number>({ ttlMs: 1000, maxEntries: 2, now: () => 0 });

    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("a", 3); // neu geschrieben: jetzt der jüngste
    cache.set("c", 4);

    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe(3);
    expect(cache.get("c")).toBe(4);
  });
});
