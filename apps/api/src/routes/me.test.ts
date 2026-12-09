import { getPrisma } from "@myseries/db";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { SESSION_COOKIE_NAME } from "../auth/session.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

const alice = {
  email: "alice@example.com",
  username: "alice",
  password: "sehr-geheimes-passwort",
};
const bob = {
  email: "bob@example.com",
  username: "bob",
  password: "noch-geheimeres-passwort",
};

let app: FastifyInstance;

function send(method: "POST" | "PATCH", url: string, payload: unknown, token?: string) {
  return app.inject({
    method,
    url,
    headers: { origin: WEB_URL, "content-type": "application/json" },
    payload: JSON.stringify(payload),
    cookies: token === undefined ? {} : { [SESSION_COOKIE_NAME]: token },
  });
}

function token(response: LightMyRequestResponse): string {
  const value = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME)?.value;
  expect(value).toBeDefined();
  return value ?? "";
}

async function register(user: typeof alice): Promise<string> {
  const response = await send("POST", "/auth/register", user);
  expect(response.statusCode).toBe(201);
  return token(response);
}

async function login(email: string, password: string) {
  return send("POST", "/auth/login", { email, password });
}

function me(sessionToken: string) {
  return app.inject({
    method: "GET",
    url: "/auth/me",
    cookies: { [SESSION_COOKIE_NAME]: sessionToken },
  });
}

describe.skipIf(!dbReady)("Profil-API /me (mit Test-DB)", () => {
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

  describe("ohne Session", () => {
    it("PATCH /me/profile liefert 401", async () => {
      const response = await send("PATCH", "/me/profile", { displayName: "Alice" });
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe("UNAUTHENTICATED");
    });

    it("POST /me/password liefert 401", async () => {
      const response = await send("POST", "/me/password", {
        currentPassword: alice.password,
        newPassword: "ganz-neues-passwort",
      });
      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe("UNAUTHENTICATED");
    });

    it("liefert 401 bei ungültigem Session-Token", async () => {
      const response = await send("PATCH", "/me/profile", { displayName: "X" }, "a".repeat(43));
      expect(response.statusCode).toBe(401);
    });
  });

  describe("PATCH /me/profile", () => {
    it("ändert Profilfelder und antwortet wie GET /auth/me", async () => {
      const session = await register(alice);

      const response = await send(
        "PATCH",
        "/me/profile",
        {
          displayName: "  Alice A.  ",
          username: "Alice_2",
          avatarUrl: "https://cdn.example.com/a.png",
        },
        session,
      );

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.user).toMatchObject({
        email: alice.email,
        username: "alice_2",
        displayName: "Alice A.",
        avatarUrl: "https://cdn.example.com/a.png",
      });
      expect(body.user).not.toHaveProperty("passwordHash");
      expect((await me(session)).json()).toEqual(body);
    });

    it("lässt nicht angegebene Felder unverändert und entfernt den Avatar mit null", async () => {
      const session = await register(alice);
      await send("PATCH", "/me/profile", { avatarUrl: "https://example.com/a.png" }, session);

      const response = await send("PATCH", "/me/profile", { avatarUrl: null }, session);

      expect(response.statusCode).toBe(200);
      expect(response.json().user).toMatchObject({
        username: "alice",
        displayName: "alice",
        avatarUrl: null,
      });
    });

    it("erlaubt den eigenen Benutzernamen erneut", async () => {
      const session = await register(alice);
      const response = await send("PATCH", "/me/profile", { username: "alice" }, session);
      expect(response.statusCode).toBe(200);
    });

    it("liefert 409 bei vergebenem Benutzernamen", async () => {
      await register(bob);
      const session = await register(alice);

      const response = await send("PATCH", "/me/profile", { username: "BOB" }, session);

      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({
        error: { code: "USERNAME_TAKEN", message: expect.any(String) },
      });
      expect((await me(session)).json().user.username).toBe("alice");
    });

    it.each([
      ["javascript:", "javascript:alert(1)"],
      ["http:", "http://example.com/a.png"],
      ["data:", "data:image/png;base64,AAAA"],
      ["keine URL", "kein-link"],
      ["zu lang", `https://example.com/${"a".repeat(2048)}`],
    ])("liefert 400 bei avatarUrl (%s)", async (_label, avatarUrl) => {
      const session = await register(alice);

      const response = await send("PATCH", "/me/profile", { avatarUrl }, session);

      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("VALIDATION_ERROR");
      expect((await me(session)).json().user.avatarUrl).toBeNull();
    });

    it.each([
      ["displayName leer", { displayName: "   " }],
      ["displayName zu lang", { displayName: "x".repeat(51) }],
      ["username zu kurz", { username: "ab" }],
      ["username zu lang", { username: "a".repeat(31) }],
      ["username mit Sonderzeichen", { username: "alice-b" }],
    ])("liefert 400 bei %s", async (_label, payload) => {
      const session = await register(alice);
      const response = await send("PATCH", "/me/profile", payload, session);
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("VALIDATION_ERROR");
    });
  });

  describe("POST /me/password", () => {
    const newPassword = "ganz-neues-passwort";

    it("liefert 401 bei falschem aktuellem Passwort und ändert nichts", async () => {
      const session = await register(alice);

      const response = await send(
        "POST",
        "/me/password",
        { currentPassword: "falsches-passwort", newPassword },
        session,
      );

      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe("INVALID_CREDENTIALS");
      expect((await me(session)).statusCode).toBe(200);
      expect((await login(alice.email, alice.password)).statusCode).toBe(200);
    });

    it("liefert 400 bei zu kurzem neuem Passwort", async () => {
      const session = await register(alice);

      const response = await send(
        "POST",
        "/me/password",
        { currentPassword: alice.password, newPassword: "kurz" },
        session,
      );

      expect(response.statusCode).toBe(400);
      expect((await login(alice.email, alice.password)).statusCode).toBe(200);
    });

    it("ändert das Passwort, beendet andere Sessions und behält die aktuelle", async () => {
      const current = await register(alice);
      const other = token(await login(alice.email, alice.password));
      const bobSession = await register(bob);

      const response = await send(
        "POST",
        "/me/password",
        { currentPassword: alice.password, newPassword },
        current,
      );

      expect(response.statusCode).toBe(204);
      expect((await me(current)).statusCode).toBe(200);
      expect((await me(other)).statusCode).toBe(401);
      expect((await me(bobSession)).statusCode).toBe(200);

      expect((await login(alice.email, alice.password)).statusCode).toBe(401);
      expect((await login(alice.email, newPassword)).statusCode).toBe(200);
    });
  });
});
