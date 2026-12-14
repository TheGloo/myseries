import { Prisma, TitleType, getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

const alice = { email: "alice@example.com", username: "alice", password: "sehr-geheimes-passwort" };
const bob = { email: "bob@example.com", username: "bob", password: "noch-geheimeres-passwort" };

const SHOW_ID = 1399;
const SHOW = `tv-${SHOW_ID}`;

const DEFAULT_PREFS = {
  newSeason: true,
  newEpisode: true,
  releaseDate: true,
  emailEnabled: true,
  reminderDaysBefore: null,
};

/** Ohne Datensatz: Alerts für den Titel aus (opt-in pro Titel). */
const DEFAULT_OVERRIDES = {
  enabled: false,
  newSeason: null,
  newEpisode: null,
  releaseDate: null,
  reminderOverride: false,
  reminderDaysBefore: null,
};

let app: FastifyInstance;

type Method = "GET" | "PUT" | "DELETE";

function call(
  method: Method,
  url: string,
  options: { token?: string; origin?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (method !== "GET") {
    headers.origin = options.origin ?? WEB_URL;
    headers["content-type"] = "application/json";
  }
  return app.inject({
    method,
    url,
    headers,
    payload: options.body === undefined ? undefined : JSON.stringify(options.body),
    cookies: options.token === undefined ? {} : { [SESSION_COOKIE_NAME]: options.token },
  });
}

function sessionToken(response: LightMyRequestResponse): string {
  const value = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)?.value;
  expect(value).toBeDefined();
  return value ?? "";
}

async function register(user: typeof alice): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/auth/register",
    headers: { origin: WEB_URL, "content-type": "application/json" },
    payload: JSON.stringify(user),
  });
  expect(response.statusCode).toBe(201);
  return sessionToken(response);
}

async function createShow(tmdbId = SHOW_ID): Promise<string> {
  const title = await prisma.title.create({
    data: {
      tmdbId,
      type: TitleType.TV,
      name: `Serie ${tmdbId}`,
      genres: [],
      fetchedAt: new Date(),
    },
  });
  return title.id;
}

describe.skipIf(!dbReady)("Alerts-Einstellungen (mit Test-DB)", () => {
  beforeEach(async () => {
    await resetDatabase();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true }, prisma });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("globale Einstellungen", () => {
    it("liefert ohne Datensatz die Defaults", async () => {
      const token = await register(alice);
      const response = await call("GET", "/alerts/preferences", { token });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(DEFAULT_PREFS);
    });

    it("speichert und liest Einstellungen; nicht angegebene Felder bleiben", async () => {
      const token = await register(alice);
      const put = await call("PUT", "/alerts/preferences", {
        token,
        body: { newEpisode: false, reminderDaysBefore: 30 },
      });
      expect(put.statusCode).toBe(200);
      expect(put.json()).toEqual({ ...DEFAULT_PREFS, newEpisode: false, reminderDaysBefore: 30 });

      const second = await call("PUT", "/alerts/preferences", {
        token,
        body: { emailEnabled: false, reminderDaysBefore: null },
      });
      expect(second.statusCode).toBe(200);

      const get = await call("GET", "/alerts/preferences", { token });
      expect(get.json()).toEqual({
        ...DEFAULT_PREFS,
        newEpisode: false,
        emailEnabled: false,
        reminderDaysBefore: null,
      });
    });

    it.each([
      { reminderDaysBefore: 31 },
      { reminderDaysBefore: -1 },
      { newSeason: "nein" },
      { x: 1 },
    ])("ungültiger Body %j liefert 400", async (body) => {
      const token = await register(alice);
      const response = await call("PUT", "/alerts/preferences", { token, body });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("VALIDATION_ERROR");
      expect(await prisma.userAlertPreferences.count()).toBe(0);
    });

    it("ohne Session 401", async () => {
      expect((await call("GET", "/alerts/preferences")).statusCode).toBe(401);
      const put = await call("PUT", "/alerts/preferences", { body: { newSeason: false } });
      expect(put.statusCode).toBe(401);
    });

    it("ohne gültigen Origin 403", async () => {
      const token = await register(alice);
      const response = await call("PUT", "/alerts/preferences", {
        token,
        origin: "https://evil.example",
        body: { newSeason: false },
      });
      expect(response.statusCode).toBe(403);
    });

    it("Einstellungen anderer User bleiben unberührt", async () => {
      const aliceToken = await register(alice);
      const bobToken = await register(bob);
      await call("PUT", "/alerts/preferences", { token: bobToken, body: { newSeason: false } });
      await call("PUT", "/alerts/preferences", {
        token: aliceToken,
        body: { releaseDate: false, reminderDaysBefore: 2 },
      });

      const bobPrefs = await call("GET", "/alerts/preferences", { token: bobToken });
      expect(bobPrefs.json()).toEqual({ ...DEFAULT_PREFS, newSeason: false });
      const alicePrefs = await call("GET", "/alerts/preferences", { token: aliceToken });
      expect(alicePrefs.json()).toEqual({
        ...DEFAULT_PREFS,
        releaseDate: false,
        reminderDaysBefore: 2,
      });
    });
  });

  describe("Einstellungen pro Titel", () => {
    const url = `/titles/${SHOW}/alert-settings`;

    it("liefert ohne Datensatz ausgeschaltete Alerts (Standard: aus)", async () => {
      const token = await register(alice);
      await createShow();
      await call("PUT", "/alerts/preferences", {
        token,
        body: { newEpisode: false, reminderDaysBefore: 3 },
      });

      const response = await call("GET", url, { token });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        titleId: SHOW,
        overrides: DEFAULT_OVERRIDES,
        isCustomized: false,
        effective: {
          enabled: false,
          newSeason: false,
          newEpisode: false,
          releaseDate: false,
          emailEnabled: true,
          reminderDaysBefore: null,
        },
      });
    });

    it("enabled=true übernimmt die globalen Werte", async () => {
      const token = await register(alice);
      await createShow();
      await call("PUT", "/alerts/preferences", {
        token,
        body: { newEpisode: false, reminderDaysBefore: 3 },
      });

      const response = await call("PUT", url, { token, body: { enabled: true } });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        overrides: { ...DEFAULT_OVERRIDES, enabled: true },
        isCustomized: true,
        effective: {
          enabled: true,
          newSeason: true,
          newEpisode: false,
          releaseDate: true,
          emailEnabled: true,
          reminderDaysBefore: 3,
        },
      });
    });

    it("speichert Overrides; Override schlägt global", async () => {
      const token = await register(alice);
      await createShow();
      await call("PUT", "/alerts/preferences", {
        token,
        body: { newEpisode: false, reminderDaysBefore: 3 },
      });

      const put = await call("PUT", url, {
        token,
        body: {
          enabled: true,
          newEpisode: true,
          releaseDate: false,
          reminderOverride: true,
          reminderDaysBefore: null,
        },
      });
      expect(put.statusCode).toBe(200);
      expect(put.json()).toMatchObject({
        overrides: {
          ...DEFAULT_OVERRIDES,
          enabled: true,
          newEpisode: true,
          releaseDate: false,
          reminderOverride: true,
        },
        isCustomized: true,
        effective: { newEpisode: true, releaseDate: false, reminderDaysBefore: null },
      });

      // Teilweises Update: bisherige Overrides bleiben, null übernimmt wieder global.
      const second = await call("PUT", url, { token, body: { releaseDate: null } });
      expect(second.json()).toMatchObject({
        overrides: { newEpisode: true, releaseDate: null, reminderOverride: true },
        effective: { newEpisode: true, releaseDate: true },
      });

      const get = await call("GET", url, { token });
      expect(get.json()).toEqual(second.json());
    });

    it("reminderOverride=false setzt den eigenen Abstand zurück", async () => {
      const token = await register(alice);
      await createShow();
      await call("PUT", url, { token, body: { reminderOverride: true, reminderDaysBefore: 7 } });
      const response = await call("PUT", url, { token, body: { reminderOverride: false } });
      expect(response.json().overrides).toMatchObject({
        reminderOverride: false,
        reminderDaysBefore: null,
      });
    });

    it("enabled=false deaktiviert alle effektiven Alerts", async () => {
      const token = await register(alice);
      await createShow();
      const response = await call("PUT", url, { token, body: { enabled: false, newSeason: true } });
      expect(response.statusCode).toBe(200);
      expect(response.json().effective).toEqual({
        enabled: false,
        newSeason: false,
        newEpisode: false,
        releaseDate: false,
        emailEnabled: true,
        reminderDaysBefore: null,
      });
    });

    it("DELETE setzt auf Default zurück", async () => {
      const token = await register(alice);
      await createShow();
      await call("PUT", url, { token, body: { enabled: true, newSeason: false } });

      const del = await call("DELETE", url, { token });
      expect(del.statusCode).toBe(204);
      const get = await call("GET", url, { token });
      expect(get.json()).toMatchObject({ overrides: DEFAULT_OVERRIDES, isCustomized: false });
      expect(get.json().effective.enabled).toBe(false);
      expect(await prisma.titleAlertSetting.count()).toBe(0);

      // Idempotent: erneutes DELETE ohne Datensatz.
      expect((await call("DELETE", url, { token })).statusCode).toBe(204);
    });

    it("unbekannter Titel liefert 404", async () => {
      const token = await register(alice);
      for (const method of ["GET", "PUT", "DELETE"] as const) {
        const response = await call(method, `/titles/tv-424242/alert-settings`, {
          token,
          body: method === "PUT" ? { enabled: false } : undefined,
        });
        expect(response.statusCode).toBe(404);
        expect(response.json().error.code).toBe("NOT_FOUND");
      }
    });

    it.each([
      { reminderOverride: true, reminderDaysBefore: 31 },
      { reminderDaysBefore: 5 },
      { enabled: null },
      { unbekannt: true },
    ])("ungültiger Body %j liefert 400", async (body) => {
      const token = await register(alice);
      await createShow();
      const response = await call("PUT", url, { token, body });
      expect(response.statusCode).toBe(400);
      expect(await prisma.titleAlertSetting.count()).toBe(0);
    });

    it("ungültige Titel-ID liefert 400", async () => {
      const token = await register(alice);
      expect((await call("GET", "/titles/abc/alert-settings", { token })).statusCode).toBe(400);
    });

    it("ohne Session 401", async () => {
      await createShow();
      expect((await call("GET", url)).statusCode).toBe(401);
      expect((await call("PUT", url, { body: { enabled: false } })).statusCode).toBe(401);
      expect((await call("DELETE", url)).statusCode).toBe(401);
      expect(await prisma.titleAlertSetting.count()).toBe(0);
    });

    it("Daten anderer User bleiben unberührt", async () => {
      const aliceToken = await register(alice);
      const bobToken = await register(bob);
      await createShow();
      await call("PUT", url, { token: bobToken, body: { enabled: true, newSeason: false } });
      await call("PUT", url, { token: aliceToken, body: { enabled: false } });

      const bobView = await call("GET", url, { token: bobToken });
      expect(bobView.json()).toMatchObject({
        overrides: { ...DEFAULT_OVERRIDES, enabled: true, newSeason: false },
        effective: { enabled: true, newSeason: false },
      });

      await call("DELETE", url, { token: aliceToken });
      const bobAfter = await call("GET", url, { token: bobToken });
      expect(bobAfter.json()).toEqual(bobView.json());
      expect(await prisma.titleAlertSetting.count()).toBe(1);
    });
  });

  describe("Datenbank-Constraints", () => {
    it("UserAlertPreferences: reminderDaysBefore ausserhalb 0–30 wird abgelehnt", async () => {
      await register(alice);
      const user = await prisma.user.findUniqueOrThrow({ where: { username: alice.username } });
      await expect(
        prisma.userAlertPreferences.create({ data: { userId: user.id, reminderDaysBefore: 31 } }),
      ).rejects.toThrow();
    });

    it("TitleAlertSetting: eindeutig pro User und Titel, Abstand nur mit Override", async () => {
      await register(alice);
      const user = await prisma.user.findUniqueOrThrow({ where: { username: alice.username } });
      const titleId = await createShow();
      await prisma.titleAlertSetting.create({ data: { userId: user.id, titleId } });
      await expect(
        prisma.titleAlertSetting.create({ data: { userId: user.id, titleId } }),
      ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      await prisma.titleAlertSetting.deleteMany();
      await expect(
        prisma.titleAlertSetting.create({
          data: { userId: user.id, titleId, reminderDaysBefore: 3 },
        }),
      ).rejects.toThrow();
    });

    it("Notification: dedupeKey eindeutig pro User, ContentEvent-Löschung setzt null", async () => {
      await register(alice);
      const user = await prisma.user.findUniqueOrThrow({ where: { username: alice.username } });
      const titleId = await createShow();
      const event = await prisma.contentEvent.create({
        data: { titleId, type: "NEW_SEASON", dedupeKey: "season:2" },
      });
      const notification = await prisma.notification.create({
        data: {
          userId: user.id,
          kind: "CONTENT_EVENT",
          contentEventId: event.id,
          titleId,
          payload: { titleName: "Serie" },
          dedupeKey: `event:${event.id}`,
        },
      });
      expect(notification.emailAttempts).toBe(0);
      await expect(
        prisma.notification.create({
          data: {
            userId: user.id,
            kind: "CONTENT_EVENT",
            titleId,
            payload: {},
            dedupeKey: `event:${event.id}`,
          },
        }),
      ).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);

      await prisma.contentEvent.delete({ where: { id: event.id } });
      const after = await prisma.notification.findUniqueOrThrow({ where: { id: notification.id } });
      expect(after.contentEventId).toBeNull();
    });
  });
});
