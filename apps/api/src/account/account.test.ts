import {
  FriendshipStatus,
  NotificationKind,
  TitleType,
  WatchStatus,
  getPrisma,
} from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { exportFileName } from "./routes.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

const alice = { email: "alice@example.com", username: "alice", password: "sehr-geheimes-passwort" };
const bob = { email: "bob@example.com", username: "bob", password: "noch-geheimeres-passwort" };

let app: FastifyInstance;

async function register(user: typeof alice): Promise<{ token: string; userId: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/auth/register",
    headers: { origin: WEB_URL, "content-type": "application/json" },
    payload: JSON.stringify(user),
  });
  expect(response.statusCode).toBe(201);
  const token = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME)?.value ?? "";
  const { id } = await prisma.user.findUniqueOrThrow({ where: { username: user.username } });
  return { token, userId: id };
}

function deleteAccount(token: string | undefined, body: unknown): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "POST",
    url: "/me/delete",
    headers: { origin: WEB_URL, "content-type": "application/json" },
    payload: JSON.stringify(body),
    cookies: token === undefined ? {} : { [SESSION_COOKIE_NAME]: token },
  });
}

function exportAccount(token?: string): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "GET",
    url: "/me/export",
    cookies: token === undefined ? {} : { [SESSION_COOKIE_NAME]: token },
  });
}

/** Legt für `userId` eine Serie mit einer Episode an, in der Standardliste, gesehen, mit Alerts. */
async function seedUserData(userId: string) {
  const title = await prisma.title.create({
    data: {
      tmdbId: 1399,
      type: TitleType.TV,
      name: "Game of Thrones",
      genres: [],
      fetchedAt: new Date(),
      seasons: {
        create: {
          seasonNumber: 1,
          name: "Staffel 1",
          episodeCount: 1,
          episodes: { create: { episodeNumber: 1, name: "Der Winter naht" } },
        },
      },
    },
    include: { seasons: { include: { episodes: true } } },
  });
  const episodeId = title.seasons[0]?.episodes[0]?.id ?? "";
  const list = await prisma.watchlist.findFirstOrThrow({ where: { userId, isDefault: true } });
  await prisma.watchlistItem.create({
    data: { watchlistId: list.id, titleId: title.id, status: WatchStatus.WATCHING },
  });
  await prisma.episodeProgress.create({ data: { userId, episodeId } });
  await prisma.userAlertPreferences.create({ data: { userId, emailEnabled: false } });
  await prisma.titleAlertSetting.create({ data: { userId, titleId: title.id, enabled: false } });
  await prisma.notification.create({
    data: {
      userId,
      kind: NotificationKind.CONTENT_EVENT,
      titleId: title.id,
      payload: { titleName: "Game of Thrones" },
      dedupeKey: "test-1",
    },
  });
  return title;
}

async function befriend(requesterId: string, addresseeId: string): Promise<void> {
  const [userLowId, userHighId] = [requesterId, addresseeId].sort();
  await prisma.friendship.create({
    data: {
      requesterId,
      addresseeId,
      userLowId: userLowId ?? "",
      userHighId: userHighId ?? "",
      status: FriendshipStatus.ACCEPTED,
      respondedAt: new Date(),
    },
  });
}

describe.skipIf(!dbReady)("Konto: Export und Löschen (mit Test-DB)", () => {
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

  describe("GET /me/export", () => {
    it("verlangt eine Session", async () => {
      expect((await exportAccount()).statusCode).toBe(401);
    });

    it("liefert alle Daten des Kontos als JSON-Datei, ohne Geheimnisse", async () => {
      const { token, userId } = await register(alice);
      const other = await register(bob);
      await seedUserData(userId);
      await befriend(other.userId, userId);

      const response = await exportAccount(token);

      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toContain("application/json");
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.headers["content-disposition"]).toMatch(
        /^attachment; filename="myseries-export-alice-\d{4}-\d{2}-\d{2}\.json"$/,
      );
      const body = response.json();
      expect(body).toMatchObject({
        format: "myseries-export",
        version: 1,
        account: {
          email: "alice@example.com",
          username: "alice",
          privacy: { profileVisibility: "FRIENDS" },
          activeSessions: 1,
        },
        watchlists: [
          {
            name: "Meine Watchlist",
            isDefault: true,
            items: [
              {
                title: { id: "tv-1399", type: "tv", name: "Game of Thrones" },
                status: "WATCHING",
              },
            ],
          },
        ],
        watchedEpisodes: [
          {
            title: { id: "tv-1399" },
            seasonNumber: 1,
            episodeNumber: 1,
            episodeName: "Der Winter naht",
          },
        ],
        friendships: [{ username: "bob", direction: "incoming", status: "ACCEPTED" }],
        alerts: {
          preferences: { emailEnabled: false },
          titles: [{ title: { id: "tv-1399" }, enabled: false }],
        },
        notifications: [
          {
            kind: "CONTENT_EVENT",
            title: { id: "tv-1399" },
            payload: { titleName: "Game of Thrones" },
          },
        ],
      });
      expect(response.body).not.toMatch(/passwordHash|tokenHash|argon2/);
      expect(response.body).not.toContain(token);
    });

    it("enthält keine Daten anderer User", async () => {
      const { token } = await register(alice);
      const other = await register(bob);
      await seedUserData(other.userId);

      const body = (await exportAccount(token)).json();
      expect(body.watchlists[0].items).toEqual([]);
      expect(body.watchedEpisodes).toEqual([]);
      expect(body.notifications).toEqual([]);
      expect(body.alerts).toEqual({ preferences: null, titles: [] });
    });
  });

  describe("POST /me/delete", () => {
    it("verlangt eine Session und den CSRF-Schutz", async () => {
      expect((await deleteAccount(undefined, { password: alice.password })).statusCode).toBe(401);

      const { token } = await register(alice);
      const noOrigin = await app.inject({
        method: "POST",
        url: "/me/delete",
        headers: { "content-type": "application/json" },
        payload: JSON.stringify({ password: alice.password }),
        cookies: { [SESSION_COOKIE_NAME]: token },
      });
      expect(noOrigin.statusCode).toBe(403);
      expect(await prisma.user.count()).toBe(1);
    });

    it("verlangt ein Passwort", async () => {
      const { token } = await register(alice);
      expect((await deleteAccount(token, {})).statusCode).toBe(400);
      expect((await deleteAccount(token, { password: "" })).statusCode).toBe(400);
    });

    it("lehnt ein falsches Passwort ab und lässt das Konto bestehen", async () => {
      const { token, userId } = await register(alice);

      const response = await deleteAccount(token, { password: "falsches-passwort" });

      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe("INVALID_CREDENTIALS");
      expect(await prisma.user.findUnique({ where: { id: userId } })).not.toBeNull();
    });

    it("löscht das Konto samt allen Daten, beendet die Session und lässt andere unberührt", async () => {
      const { token, userId } = await register(alice);
      const other = await register(bob);
      const title = await seedUserData(userId);
      await befriend(userId, other.userId);
      const bobList = await prisma.watchlist.findFirstOrThrow({
        where: { userId: other.userId, isDefault: true },
      });
      await prisma.watchlistItem.create({ data: { watchlistId: bobList.id, titleId: title.id } });

      const response = await deleteAccount(token, { password: alice.password });

      expect(response.statusCode).toBe(204);
      const cleared = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME);
      expect(cleared?.value).toBe("");
      expect(await prisma.user.findUnique({ where: { id: userId } })).toBeNull();
      for (const count of [
        prisma.session.count({ where: { userId } }),
        prisma.watchlist.count({ where: { userId } }),
        prisma.episodeProgress.count({ where: { userId } }),
        prisma.friendship.count(),
        prisma.userAlertPreferences.count({ where: { userId } }),
        prisma.titleAlertSetting.count({ where: { userId } }),
        prisma.notification.count({ where: { userId } }),
      ]) {
        expect(await count).toBe(0);
      }
      // Katalog und Daten anderer User bleiben erhalten.
      expect(await prisma.title.count()).toBe(1);
      expect(await prisma.watchlistItem.count({ where: { watchlistId: bobList.id } })).toBe(1);
      const me = await app.inject({
        method: "GET",
        url: "/auth/me",
        cookies: { [SESSION_COOKIE_NAME]: other.token },
      });
      expect(me.statusCode).toBe(200);

      // Die alte Session gilt nicht mehr.
      expect((await exportAccount(token)).statusCode).toBe(401);
    });

    it("gibt den Benutzernamen und die E-Mail-Adresse wieder frei", async () => {
      const { token } = await register(alice);
      expect((await deleteAccount(token, { password: alice.password })).statusCode).toBe(204);

      await register(alice);
      expect(await prisma.user.count()).toBe(1);
    });
  });

  it("bildet den Dateinamen aus Benutzername und Datum", () => {
    expect(exportFileName("anna", new Date("2026-12-10T23:00:00Z"))).toBe(
      "myseries-export-anna-2026-12-10.json",
    );
  });
});
