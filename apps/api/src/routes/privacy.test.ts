import { getPrisma } from "@myseries/db";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

const DEFAULTS = {
  profileVisibility: "FRIENDS",
  watchlistVisibility: "FRIENDS",
  statsVisibility: "FRIENDS",
};

let app: FastifyInstance;

function cookies(token?: string): Record<string, string> {
  return token === undefined ? {} : { [SESSION_COOKIE_NAME]: token };
}

function getPrivacy(token?: string) {
  return app.inject({ method: "GET", url: "/me/privacy", cookies: cookies(token) });
}

function patchPrivacy(payload: unknown, token?: string, origin = WEB_URL) {
  return app.inject({
    method: "PATCH",
    url: "/me/privacy",
    headers: { origin, "content-type": "application/json" },
    payload: JSON.stringify(payload),
    cookies: cookies(token),
  });
}

async function register(): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/auth/register",
    headers: { origin: WEB_URL, "content-type": "application/json" },
    payload: JSON.stringify({
      email: "alice@example.com",
      username: "alice",
      password: "sehr-geheimes-passwort",
    }),
  });
  expect(response.statusCode).toBe(201);
  const value = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)?.value;
  expect(value).toBeDefined();
  return value ?? "";
}

describe.skipIf(!dbReady)("Privacy-API /me/privacy (mit Test-DB)", () => {
  beforeEach(async () => {
    await resetDatabase();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("GET liefert die Defaults FRIENDS", async () => {
    const session = await register();
    const response = await getPrivacy(session);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ privacy: DEFAULTS });
  });

  it("PATCH ändert nur die übergebenen Felder", async () => {
    const session = await register();

    const response = await patchPrivacy(
      { profileVisibility: "PUBLIC", statsVisibility: "NOBODY" },
      session,
    );
    expect(response.statusCode).toBe(200);
    const expected = {
      profileVisibility: "PUBLIC",
      watchlistVisibility: "FRIENDS",
      statsVisibility: "NOBODY",
    };
    expect(response.json()).toEqual({ privacy: expected });
    expect((await getPrivacy(session)).json()).toEqual({ privacy: expected });
  });

  it("PATCH mit leerem Objekt ändert nichts", async () => {
    const session = await register();
    const response = await patchPrivacy({}, session);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ privacy: DEFAULTS });
  });

  it.each([
    { profileVisibility: "EVERYONE" },
    { watchlistVisibility: "friends" },
    { statsVisibility: null },
    { profileVisibility: 1 },
    { profileVisibility: "PUBLIC", unknown: true },
  ])("PATCH mit ungültigem Body %j liefert 400", async (payload) => {
    const session = await register();
    const response = await patchPrivacy(payload, session);
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("VALIDATION_ERROR");
    expect((await getPrivacy(session)).json()).toEqual({ privacy: DEFAULTS });
  });

  it("ohne Session liefern GET und PATCH 401", async () => {
    const get = await getPrivacy();
    expect(get.statusCode).toBe(401);
    expect(get.json().error.code).toBe("UNAUTHENTICATED");

    const patch = await patchPrivacy({ profileVisibility: "PUBLIC" });
    expect(patch.statusCode).toBe(401);
    expect(patch.json().error.code).toBe("UNAUTHENTICATED");
  });

  it("PATCH mit falschem Origin liefert 403", async () => {
    const session = await register();
    const response = await patchPrivacy(
      { profileVisibility: "PUBLIC" },
      session,
      "https://evil.example",
    );
    expect(response.statusCode).toBe(403);
    expect((await getPrivacy(session)).json()).toEqual({ privacy: DEFAULTS });
  });
});
