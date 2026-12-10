import { describe, expect, it } from "vitest";

import {
  describeScope,
  MAX_VOICE_ENTRIES,
  matchScore,
  normalizeTitle,
  parseWatchedText,
} from "./voice-import";

describe("parseWatchedText", () => {
  it("trennt Titel an Kommas und «und»", () => {
    expect(parseWatchedText("Breaking Bad, Dark und The Office")).toEqual([
      { query: "Breaking Bad", scope: { kind: "all" } },
      { query: "Dark", scope: { kind: "all" } },
      { query: "The Office", scope: { kind: "all" } },
    ]);
  });

  it("entfernt Füllwörter am Anfang und Ende", () => {
    expect(parseWatchedText("Ich habe schon Breaking Bad komplett gesehen")).toEqual([
      { query: "Breaking Bad", scope: { kind: "all" } },
    ]);
    expect(parseWatchedText("Stranger Things hab ich auch geschaut.")).toEqual([
      { query: "Stranger Things", scope: { kind: "all" } },
    ]);
  });

  it("lässt Artikel im Titel stehen", () => {
    expect(parseWatchedText("ich habe die Simpsons gesehen")[0]?.query).toBe("die Simpsons");
  });

  it("erkennt Staffelbereiche, Listen und Zahlwörter", () => {
    expect(parseWatchedText("Dark Staffel 1 bis 3")[0]).toEqual({
      query: "Dark",
      scope: { kind: "seasons", seasons: [1, 2, 3] },
    });
    expect(parseWatchedText("Staffel 1 und 2 von Dark")[0]).toEqual({
      query: "Dark",
      scope: { kind: "seasons", seasons: [1, 2] },
    });
    expect(parseWatchedText("Dark Staffeln 1, 2 und 4")[0]?.scope).toEqual({
      kind: "seasons",
      seasons: [1, 2, 4],
    });
    expect(parseWatchedText("Dark Staffel eins")[0]).toEqual({
      query: "Dark",
      scope: { kind: "seasons", seasons: [1] },
    });
    expect(parseWatchedText("Dark Staffel zwei bis vier")[0]?.scope).toEqual({
      kind: "seasons",
      seasons: [2, 3, 4],
    });
  });

  it("erkennt Ordnungszahlen und «die ersten N Staffeln»", () => {
    expect(parseWatchedText("die erste Staffel von Fargo")[0]).toEqual({
      query: "Fargo",
      scope: { kind: "seasons", seasons: [1] },
    });
    expect(parseWatchedText("von Fargo die 3. Staffel")[0]?.scope).toEqual({
      kind: "seasons",
      seasons: [3],
    });
    expect(parseWatchedText("Ich habe die ersten zwei Staffeln von Dark gesehen")[0]).toEqual({
      query: "Dark",
      scope: { kind: "seasons", seasons: [1, 2] },
    });
    expect(parseWatchedText("Fargo bis zur dritten Staffel")[0]?.scope).toEqual({
      kind: "seasons",
      seasons: [1, 2, 3],
    });
    expect(parseWatchedText("Fargo bis Staffel 2")[0]?.scope).toEqual({
      kind: "seasons",
      seasons: [1, 2],
    });
  });

  it("erkennt Folgenangaben", () => {
    expect(parseWatchedText("The Office bis Staffel 3 Folge 4")[0]).toEqual({
      query: "The Office",
      scope: { kind: "episodes", fullSeasons: [1, 2], season: 3, episode: 4 },
    });
    expect(parseWatchedText("The Office Staffel 3, Folge 4")[0]).toEqual({
      query: "The Office",
      scope: { kind: "episodes", fullSeasons: [], season: 3, episode: 4 },
    });
    expect(parseWatchedText("bis Folge 5 der zweiten Staffel von Severance")[0]).toEqual({
      query: "Severance",
      scope: { kind: "episodes", fullSeasons: [1], season: 2, episode: 5 },
    });
  });

  it("«alle Staffeln» zählt als ganz gesehen", () => {
    expect(parseWatchedText("alle Staffeln von Friends")[0]).toEqual({
      query: "Friends",
      scope: { kind: "all" },
    });
  });

  it("verarbeitet einen ganzen Satz mit mehreren Angaben", () => {
    const entries = parseWatchedText(
      "Ich habe Breaking Bad gesehen, von Dark Staffel 1 und 2, außerdem The Office bis Staffel 3 Folge 4 und den Film Inception",
    );
    expect(entries.map((entry) => entry.query)).toEqual([
      "Breaking Bad",
      "Dark",
      "The Office",
      "Inception",
    ]);
    expect(entries[1]?.scope).toEqual({ kind: "seasons", seasons: [1, 2] });
  });

  it("ignoriert leere Abschnitte, Duplikate und begrenzt die Anzahl", () => {
    expect(parseWatchedText(" , und ich habe schon gesehen. ")).toEqual([]);
    expect(parseWatchedText("Dark, dark").length).toBe(1);
    const many = Array.from(
      { length: 30 },
      (_, index) => `Titel ${String.fromCharCode(65 + index)}`,
    );
    expect(parseWatchedText(many.join(", ")).length).toBe(MAX_VOICE_ENTRIES);
  });
});

describe("matchScore", () => {
  it("bewertet gleiche Namen mit 1, auch ohne Artikel und Akzente", () => {
    expect(matchScore("office", "The Office")).toBe(1);
    expect(matchScore("haus des geldes", "Haus des Geldes")).toBe(1);
    expect(matchScore("pokemon", "Pokémon")).toBe(1);
  });

  it("gibt enthaltenen Namen mindestens 0.8", () => {
    expect(matchScore("Star Wars", "Star Wars: Andor")).toBeGreaterThanOrEqual(0.8);
  });

  it("bewertet fremde Namen tief", () => {
    expect(matchScore("Dark", "Breaking Bad")).toBeLessThan(0.4);
    expect(matchScore("", "Dark")).toBe(0);
  });

  it("toleriert kleine Erkennungsfehler", () => {
    expect(matchScore("Breaking Bat", "Breaking Bad")).toBeGreaterThan(0.85);
  });
});

describe("normalizeTitle", () => {
  it("vereinheitlicht Schreibweisen", () => {
    expect(normalizeTitle("Rick & Morty!")).toBe("rick und morty");
    expect(normalizeTitle("Straße")).toBe("strasse");
  });
});

describe("describeScope", () => {
  it("beschreibt den Umfang", () => {
    expect(describeScope({ kind: "all" })).toBe("Ganz gesehen");
    expect(describeScope({ kind: "seasons", seasons: [2] })).toBe("Staffel 2");
    expect(describeScope({ kind: "seasons", seasons: [1, 2, 3] })).toBe("Staffeln 1–3");
    expect(describeScope({ kind: "seasons", seasons: [1, 3] })).toBe("Staffeln 1 und 3");
    expect(describeScope({ kind: "episodes", fullSeasons: [1, 2], season: 3, episode: 4 })).toBe(
      "Staffeln 1–2, Staffel 3 bis Folge 4",
    );
  });
});
