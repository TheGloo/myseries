import { NotificationKind, type Prisma, TitleType, getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { NOTIFICATIONS_PAGE_SIZE } from "./routes.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

const alice = { email: "alice@example.com", username: "alice", password: "sehr-geheimes-passwort" };
const bob = { email: "bob@example.com", username: "bob", password: "noch-geheimeres-passwort" };

let app: FastifyInstance;

function call(
  method: "GET" | "POST",
  url: string,
  options: { token?: string; origin?: string } = {},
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
    cookies: options.token === undefined ? {} : { [SESSION_COOKIE_NAME]: options.token },
  });
}

function sessionToken(response: LightMyRequestResponse): string {
  const value = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)?.value;
  expect(value).toBeDefined();
  return value ?? "";
}

async function register(user: typeof alice): Promise<{ token: string; userId: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/auth/register",
    headers: { origin: WEB_URL, "content-type": "application/json" },
    payload: JSON.stringify(user),
  });
  expect(response.statusCode).toBe(201);
  const userId = (response.json() as { user: { id: string } }).user.id;
  return { token: sessionToken(response), userId };
}

async function createShow(tmdbId = 1399): Promise<string> {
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

let sequence = 0;

/** Legt eine Benachrichtigung an; `minutesAgo` steuert die Sortierung nach createdAt. */
async function createNotification(
  userId: string,
  titleId: string,
  options: {
    minutesAgo?: number;
    read?: boolean;
    kind?: NotificationKind;
    payload?: Prisma.InputJsonObject;
    eventDate?: Date;
  } = {},
) {
  sequence += 1;
  return prisma.notification.create({
    data: {
      userId,
      titleId,
      kind: options.kind ?? NotificationKind.CONTENT_EVENT,
      payload: options.payload ?? { titleName: "Game of Thrones", eventType: "NEW_EPISODE" },
      eventDate: options.eventDate,
      dedupeKey: `test-${sequence}`,
      createdAt: new Date(Date.now() - (options.minutesAgo ?? 0) * 60_000),
      readAt: options.read ? new Date() : null,
    },
  });
}

describe.skipIf(!dbReady)("Notifications-API (mit Test-DB)", () => {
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

  it("listet nur eigene Benachrichtigungen, absteigend nach createdAt, mit Anzeigedaten", async () => {
    const a = await register(alice);
    const b = await register(bob);
    const titleId = await createShow();
    const older = await createNotification(a.userId, titleId, {
      minutesAgo: 10,
      payload: { titleName: "Game of Thrones", eventType: "NEW_SEASON", seasonNumber: 9 },
    });
    const newer = await createNotification(a.userId, titleId, {
      minutesAgo: 1,
      kind: NotificationKind.REMINDER,
      eventDate: new Date("2030-01-10T00:00:00.000Z"),
      payload: { titleName: "Game of Thrones", daysBefore: 3 },
    });
    await createNotification(b.userId, titleId);

    const response = await call("GET", "/notifications", { token: a.token });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.nextCursor).toBeNull();
    expect(body.notifications.map((n: { id: string }) => n.id)).toEqual([newer.id, older.id]);
    expect(body.notifications[0]).toMatchObject({
      type: "REMINDER",
      title: { id: "tv-1399", name: "Game of Thrones", type: "tv" },
      eventDate: "2030-01-10T00:00:00.000Z",
      daysUntil: 3,
      readAt: null,
    });
    expect(body.notifications[1]).toMatchObject({ type: "NEW_SEASON", seasonNumber: 9 });
  });

  it("filtert mit unread=1 auf ungelesene", async () => {
    const a = await register(alice);
    const titleId = await createShow();
    const unread = await createNotification(a.userId, titleId, { minutesAgo: 2 });
    await createNotification(a.userId, titleId, { minutesAgo: 1, read: true });

    const all = await call("GET", "/notifications", { token: a.token });
    expect(all.json().notifications).toHaveLength(2);

    const response = await call("GET", "/notifications?unread=1", { token: a.token });
    expect(response.statusCode).toBe(200);
    expect(response.json().notifications.map((n: { id: string }) => n.id)).toEqual([unread.id]);
  });

  it("paginiert per Cursor in Seiten zu 20", async () => {
    const a = await register(alice);
    const titleId = await createShow();
    const total = NOTIFICATIONS_PAGE_SIZE + 5;
    for (let i = 0; i < total; i += 1) {
      await createNotification(a.userId, titleId, { minutesAgo: i });
    }

    const first = await call("GET", "/notifications", { token: a.token });
    const firstBody = first.json();
    expect(firstBody.notifications).toHaveLength(NOTIFICATIONS_PAGE_SIZE);
    expect(typeof firstBody.nextCursor).toBe("string");

    const second = await call(
      "GET",
      `/notifications?cursor=${encodeURIComponent(firstBody.nextCursor)}`,
      { token: a.token },
    );
    expect(second.statusCode).toBe(200);
    const secondBody = second.json();
    expect(secondBody.notifications).toHaveLength(5);
    expect(secondBody.nextCursor).toBeNull();

    const ids = [...firstBody.notifications, ...secondBody.notifications].map(
      (n: { id: string }) => n.id,
    );
    expect(new Set(ids).size).toBe(total);
    const dates = [...firstBody.notifications, ...secondBody.notifications].map(
      (n: { createdAt: string }) => n.createdAt,
    );
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("lehnt ungültigen Cursor mit 400 ab", async () => {
    const a = await register(alice);
    const response = await call("GET", "/notifications?cursor=kaputt", { token: a.token });
    expect(response.statusCode).toBe(400);
  });

  it("read-all setzt den Zähler auf 0 und lässt fremde unberührt", async () => {
    const a = await register(alice);
    const b = await register(bob);
    const titleId = await createShow();
    await createNotification(a.userId, titleId);
    await createNotification(a.userId, titleId);
    await createNotification(b.userId, titleId);

    const before = await call("GET", "/notifications/unread-count", { token: a.token });
    expect(before.json()).toEqual({ count: 2 });

    const readAll = await call("POST", "/notifications/read-all", { token: a.token });
    expect(readAll.statusCode).toBe(204);

    const after = await call("GET", "/notifications/unread-count", { token: a.token });
    expect(after.json()).toEqual({ count: 0 });
    const bobCount = await call("GET", "/notifications/unread-count", { token: b.token });
    expect(bobCount.json()).toEqual({ count: 1 });
  });

  it("markiert eine einzelne Benachrichtigung als gelesen (idempotent)", async () => {
    const a = await register(alice);
    const titleId = await createShow();
    const target = await createNotification(a.userId, titleId);
    await createNotification(a.userId, titleId);

    const response = await call("POST", `/notifications/${target.id}/read`, { token: a.token });
    expect(response.statusCode).toBe(204);
    const stored = await prisma.notification.findUniqueOrThrow({ where: { id: target.id } });
    expect(stored.readAt).not.toBeNull();

    const again = await call("POST", `/notifications/${target.id}/read`, { token: a.token });
    expect(again.statusCode).toBe(204);
    const count = await call("GET", "/notifications/unread-count", { token: a.token });
    expect(count.json()).toEqual({ count: 1 });
  });

  it("antwortet bei fremder oder unbekannter ID mit 404", async () => {
    const a = await register(alice);
    const b = await register(bob);
    const titleId = await createShow();
    const foreign = await createNotification(b.userId, titleId);

    const response = await call("POST", `/notifications/${foreign.id}/read`, { token: a.token });
    expect(response.statusCode).toBe(404);
    const stored = await prisma.notification.findUniqueOrThrow({ where: { id: foreign.id } });
    expect(stored.readAt).toBeNull();

    const unknown = await call("POST", "/notifications/unbekannt/read", { token: a.token });
    expect(unknown.statusCode).toBe(404);
  });

  it("antwortet ohne Session mit 401", async () => {
    for (const [method, url] of [
      ["GET", "/notifications"],
      ["GET", "/notifications/unread-count"],
      ["POST", "/notifications/read-all"],
      ["POST", "/notifications/abc/read"],
    ] as const) {
      const response = await call(method, url);
      expect(response.statusCode).toBe(401);
    }
  });

  it("antwortet bei falschem Origin mit 403", async () => {
    const a = await register(alice);
    const titleId = await createShow();
    const own = await createNotification(a.userId, titleId);

    const readAll = await call("POST", "/notifications/read-all", {
      token: a.token,
      origin: "https://evil.example",
    });
    expect(readAll.statusCode).toBe(403);
    const single = await call("POST", `/notifications/${own.id}/read`, {
      token: a.token,
      origin: "https://evil.example",
    });
    expect(single.statusCode).toBe(403);

    const count = await call("GET", "/notifications/unread-count", { token: a.token });
    expect(count.json()).toEqual({ count: 1 });
  });
});
