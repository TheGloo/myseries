import { Prisma, type PrismaClient } from "@myseries/db";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { animeSeries, rawAnimeSeries } from "./anime-fixture.test-utils.js";
import { createTmdbMock } from "./fixtures.test-utils.js";
import { describeTitleError } from "./routes.js";
import { toPgTimestamp } from "./service.js";

// Ohne Datenbank: Prisma wird durch ein Objekt ersetzt, das einen Speicherfehler wirft.

const CONNECTION_STRING = "postgresql://myseries:geheim@db.internal:5432/myseries?schema=public";

function prismaError(code: string, message: string) {
  return new Prisma.PrismaClientKnownRequestError(message, { code, clientVersion: "test" });
}

describe("GET /titles/:id: Fehler-Logging", () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it("loggt Title-ID, Prisma-Code und Meldung ohne Connection-String", async () => {
    const logs: string[] = [];
    const error = prismaError(
      "P2028",
      `Transaction API error: Transaction already closed (${CONNECTION_STRING})`,
    );
    const prisma = {
      title: { findUnique: () => Promise.reject(error) },
    } as unknown as PrismaClient;
    app = buildApp({
      tmdb: createTmdbMock(),
      prisma,
      config: { production: true },
      logger: { level: "info", stream: { write: (line: string) => logs.push(line) } },
    });

    const response = await app.inject({ method: "GET", url: "/titles/tv-37854" });

    expect(response.statusCode).toBe(500);
    const entry = logs
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((line) => line.msg === "Titel konnte nicht geladen oder gespeichert werden");
    expect(entry).toMatchObject({
      level: 50,
      titleId: "tv-37854",
      prismaCode: "P2028",
      errorName: "PrismaClientKnownRequestError",
    });
    expect(entry?.message).toContain("Transaction already closed");
    expect(JSON.stringify(entry)).not.toContain("geheim");
    expect(JSON.stringify(entry)).not.toContain("db.internal");

    // Auch der zentrale Error-Handler loggt den Fehler nur bereinigt.
    const central = logs
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((line) => line.msg === "Unerwarteter Fehler");
    expect(central).toBeDefined();
    expect(JSON.stringify(central)).toContain("P2028");
    for (const line of logs) {
      expect(line).not.toContain("geheim");
      expect(line).not.toContain("db.internal");
    }
  });
});

describe("toPgTimestamp", () => {
  it("liefert UTC ohne Zonenangabe in Millisekunden-Genauigkeit", () => {
    expect(toPgTimestamp(new Date("2024-01-31T00:00:00.000Z"))).toBe("2024-01-31 00:00:00.000");
    expect(toPgTimestamp(new Date("2010-04-17T23:59:59.123+02:00"))).toBe(
      "2010-04-17 21:59:59.123",
    );
    expect(toPgTimestamp(null)).toBeNull();
  });
});

describe("describeTitleError", () => {
  it("liest den Prisma-Code auch aus cause", () => {
    const cause = prismaError(
      "P2002",
      "Unique constraint failed on the fields: (`seasonId`,`episodeNumber`)",
    );
    const result = describeTitleError(new Error("Speichern fehlgeschlagen", { cause }));
    expect(result).toEqual({
      prismaCode: "P2002",
      errorName: "Error",
      message: "Speichern fehlgeschlagen",
    });
  });

  it("entfernt URLs und Zugangsdaten und kürzt lange Meldungen", () => {
    const result = describeTitleError(
      new Error(
        `Can't reach database server at ${CONNECTION_STRING} password=abc ${"x".repeat(600)}`,
      ),
    );
    expect(result.prismaCode).toBeNull();
    expect(result.message).not.toContain("geheim");
    expect(result.message).not.toContain("abc");
    expect(result.message).toContain("[url entfernt]");
    expect(result.message.length).toBeLessThanOrEqual(501);
  });

  it("kommt mit Nicht-Error-Werten zurecht", () => {
    expect(describeTitleError("kaputt")).toEqual({
      prismaCode: null,
      errorName: "string",
      message: "kaputt",
    });
  });
});

describe("Anime-Fixture (zod-Schema)", () => {
  it("parst ca. 1100 Episoden mit fehlenden Namen, leeren Daten und doppelten Nummern", () => {
    const raw = rawAnimeSeries(37854);
    const show = animeSeries(37854);

    expect(show.seasons).toHaveLength(21);
    expect(show.seasons[0]).toMatchObject({ seasonNumber: 0, name: "Specials", airDate: null });
    const episodes = show.seasons.flatMap((s) => s.episodes);
    expect(episodes).toHaveLength(raw.seasons.reduce((n, s) => n + (s.episodes as []).length, 0));
    expect(episodes.length).toBeGreaterThanOrEqual(1100);
    expect(episodes.some((e) => e.name === null)).toBe(true);
    expect(episodes.some((e) => e.airDate === null)).toBe(true);
    expect(episodes.some((e) => e.runtime === null)).toBe(true);
    const season1 = show.seasons[1]?.episodes.map((e) => e.episodeNumber) ?? [];
    expect(new Set(season1).size).toBe(season1.length - 1);
  });
});
