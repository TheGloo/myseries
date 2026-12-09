import { getPrisma } from "@myseries/db";
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { SESSION_COOKIE_NAME, hashToken } from "./session.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert). In CI ist die DB Pflicht;
// lokal werden die Tests übersprungen, wenn keine migrierte DB erreichbar ist.
const dbReady = await requireDatabaseInCi(prisma);

const alice = {
  email: "Alice@Example.com",
  username: "alice",
  password: "sehr-geheimes-passwort",
};

let app: FastifyInstance;

function post(url: string, payload?: unknown, extra: Partial<InjectOptions> = {}) {
  return app.inject({
    method: "POST",
    url,
    headers: { origin: WEB_URL, "content-type": "application/json", ...extra.headers },
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
    cookies: extra.cookies,
  });
}

function sessionCookie(response: LightMyRequestResponse) {
  return response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME);
}

function me(token?: string) {
  return app.inject({
    method: "GET",
    url: "/auth/me",
    cookies: token === undefined ? {} : { [SESSION_COOKIE_NAME]: token },
  });
}

describe.skipIf(!dbReady)("Auth (mit Test-DB)", () => {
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

  describe("POST /auth/register", () => {
    it("legt den User an, liefert 201 und setzt das Session-Cookie", async () => {
      const response = await post("/auth/register", alice);

      expect(response.statusCode).toBe(201);
      const body = response.json();
      expect(body.user).toMatchObject({
        email: "alice@example.com",
        username: "alice",
        displayName: "alice",
        avatarUrl: null,
      });
      expect(body.user).not.toHaveProperty("passwordHash");

      const cookie = sessionCookie(response);
      expect(cookie).toBeDefined();
      expect(cookie?.httpOnly).toBe(true);
      expect(cookie?.secure).toBe(true);
      expect(cookie?.sameSite).toBe("Lax");
      expect(cookie?.path).toBe("/");
      const maxLifetime = Date.now() + 30 * 24 * 60 * 60 * 1000;
      expect(cookie?.expires?.getTime()).toBeGreaterThan(maxLifetime - 60_000);
      expect(cookie?.expires?.getTime()).toBeLessThanOrEqual(maxLifetime + 1000);
    });

    it("speichert weder Passwort noch Session-Token im Klartext", async () => {
      const response = await post("/auth/register", alice);
      const token = sessionCookie(response)?.value ?? "";

      const user = await prisma.user.findUniqueOrThrow({ where: { email: "alice@example.com" } });
      expect(user.passwordHash).not.toContain(alice.password);
      expect(user.passwordHash).toMatch(/^\$argon2id\$/);

      const sessions = await prisma.session.findMany({ where: { userId: user.id } });
      expect(sessions).toHaveLength(1);
      expect(sessions[0]?.tokenHash).not.toBe(token);
      expect(sessions[0]?.tokenHash).toBe(hashToken(token));
      expect(Buffer.from(token, "base64url")).toHaveLength(32);
    });

    it("liefert 409 bei bereits registrierter E-Mail (unabhängig von Gross-/Kleinschreibung)", async () => {
      await post("/auth/register", alice);
      const response = await post("/auth/register", {
        ...alice,
        email: "ALICE@example.com",
        username: "alice2",
      });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({
        error: { code: "EMAIL_TAKEN", message: expect.any(String) },
      });
    });

    it("liefert 409 bei bereits vergebenem Benutzernamen", async () => {
      await post("/auth/register", alice);
      const response = await post("/auth/register", {
        ...alice,
        email: "andere@example.com",
        username: "Alice",
      });

      expect(response.statusCode).toBe(409);
      expect(response.json().error.code).toBe("USERNAME_TAKEN");
    });

    it("liefert 400 bei Passwort unter 10 Zeichen", async () => {
      const response = await post("/auth/register", { ...alice, password: "123456789" });

      expect(response.statusCode).toBe(400);
      const body = response.json();
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.details).toEqual([{ path: "password", message: expect.any(String) }]);
      expect(await prisma.user.count()).toBe(0);
    });

    it("liefert 400 bei ungültiger E-Mail und ungültigem Benutzernamen", async () => {
      const response = await post("/auth/register", {
        ...alice,
        email: "keine-mail",
        username: "a b",
      });

      expect(response.statusCode).toBe(400);
      const paths = response.json().error.details.map((d: { path: string }) => d.path);
      expect(paths).toEqual(expect.arrayContaining(["email", "username"]));
    });

    it("liefert 429 nach 5 Registrierungen pro Stunde und IP", async () => {
      for (let i = 0; i < 5; i++) {
        const response = await post("/auth/register", {
          email: `user${i}@example.com`,
          username: `user${i}`,
          password: alice.password,
        });
        expect(response.statusCode).toBe(201);
      }

      const response = await post("/auth/register", {
        email: "user5@example.com",
        username: "user5",
        password: alice.password,
      });
      expect(response.statusCode).toBe(429);
      expect(response.json().error.code).toBe("RATE_LIMITED");
      expect(response.headers["retry-after"]).toBeDefined();
    });
  });

  describe("POST /auth/login", () => {
    beforeEach(async () => {
      await post("/auth/register", alice);
    });

    it("meldet mit korrekten Daten an (200 + Cookie)", async () => {
      const response = await post("/auth/login", {
        email: "ALICE@example.com",
        password: alice.password,
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().user).toMatchObject({ username: "alice" });
      expect(response.json().user).not.toHaveProperty("passwordHash");
      const token = sessionCookie(response)?.value;
      expect(token).toBeDefined();
      expect((await me(token)).statusCode).toBe(200);
    });

    it("liefert 401 bei falschem Passwort und identische 401 bei unbekannter E-Mail", async () => {
      const wrongPassword = await post("/auth/login", {
        email: alice.email,
        password: "falsches-passwort",
      });
      const unknownEmail = await post("/auth/login", {
        email: "niemand@example.com",
        password: "falsches-passwort",
      });

      expect(wrongPassword.statusCode).toBe(401);
      expect(unknownEmail.statusCode).toBe(401);
      expect(unknownEmail.body).toBe(wrongPassword.body);
      expect(wrongPassword.json()).toEqual({
        error: { code: "INVALID_CREDENTIALS", message: "E-Mail oder Passwort ist falsch." },
      });
      expect(sessionCookie(wrongPassword)).toBeUndefined();
      expect(sessionCookie(unknownEmail)).toBeUndefined();
    });

    it("liefert 429 nach 5 Versuchen pro E-Mail in 15 Minuten", async () => {
      for (let i = 0; i < 5; i++) {
        const response = await post("/auth/login", { email: alice.email, password: "falsch-123" });
        expect(response.statusCode).toBe(401);
      }

      const blocked = await post("/auth/login", { email: alice.email, password: alice.password });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error.code).toBe("RATE_LIMITED");

      // Andere E-Mail von derselben IP ist (noch) nicht betroffen.
      const other = await post("/auth/login", { email: "bob@example.com", password: "falsch-123" });
      expect(other.statusCode).toBe(401);
    });

    it("liefert 429 nach 10 Versuchen pro IP in 15 Minuten", async () => {
      for (let i = 0; i < 10; i++) {
        const response = await post("/auth/login", {
          email: `user${i}@example.com`,
          password: "falsch-123",
        });
        expect(response.statusCode).toBe(401);
      }

      const blocked = await post("/auth/login", { email: "user10@example.com", password: "x" });
      expect(blocked.statusCode).toBe(429);
    });
  });

  describe("GET /auth/me und POST /auth/logout", () => {
    it("liefert 401 ohne Session", async () => {
      const response = await me();

      expect(response.statusCode).toBe(401);
      expect(response.json().error.code).toBe("UNAUTHENTICATED");
    });

    it("liefert 401 mit ungültigem Token", async () => {
      expect((await me("kein-gueltiges-token")).statusCode).toBe(401);
      expect((await me("A".repeat(43))).statusCode).toBe(401);
    });

    it("liefert den angemeldeten User ohne passwordHash", async () => {
      const token = sessionCookie(await post("/auth/register", alice))?.value;
      const response = await me(token);

      expect(response.statusCode).toBe(200);
      const { user } = response.json();
      expect(Object.keys(user).sort()).toEqual(
        ["avatarUrl", "createdAt", "displayName", "email", "id", "username"].sort(),
      );
      expect(response.body).not.toContain("passwordHash");
      expect(response.body).not.toContain("argon2");
    });

    it("liefert 401 für abgelaufene Sessions und löscht sie", async () => {
      const token = sessionCookie(await post("/auth/register", alice))?.value ?? "";
      await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

      expect((await me(token)).statusCode).toBe(401);
      expect(await prisma.session.count()).toBe(0);
    });

    it("meldet ab: Session gelöscht, Cookie entfernt, danach 401", async () => {
      const token = sessionCookie(await post("/auth/register", alice))?.value ?? "";
      expect((await me(token)).statusCode).toBe(200);

      const logout = await post("/auth/logout", undefined, {
        cookies: { [SESSION_COOKIE_NAME]: token },
      });

      expect(logout.statusCode).toBe(204);
      const cleared = sessionCookie(logout);
      expect(cleared?.value).toBe("");
      expect(cleared?.expires?.getTime()).toBeLessThan(Date.now());
      expect(await prisma.session.count()).toBe(0);
      expect((await me(token)).statusCode).toBe(401);
    });

    it("Logout ohne Session ist idempotent (204)", async () => {
      expect((await post("/auth/logout", {})).statusCode).toBe(204);
    });
  });

  describe("CSRF-Schutz", () => {
    it("liefert 403 bei falschem Origin", async () => {
      const response = await post("/auth/register", alice, {
        headers: { origin: "https://evil.example" },
      });

      expect(response.statusCode).toBe(403);
      expect(response.json().error.code).toBe("INVALID_ORIGIN");
      expect(await prisma.user.count()).toBe(0);
    });

    it("liefert 403 ohne Origin-Header", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/auth/login",
        headers: { "content-type": "application/json" },
        payload: JSON.stringify({ email: alice.email, password: alice.password }),
      });

      expect(response.statusCode).toBe(403);
    });

    it("liefert 415 ohne JSON-Content-Type (z. B. Formular-Post)", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/auth/login",
        headers: { origin: WEB_URL, "content-type": "application/x-www-form-urlencoded" },
        payload: "email=a%40b.ch&password=x",
      });

      expect(response.statusCode).toBe(415);
      expect(response.json().error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
    });

    it("lässt GET-Requests ohne Origin zu", async () => {
      expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    });
  });

  describe("Fehlerformat", () => {
    it("liefert bei ungültigem JSON 400 im einheitlichen Format", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/auth/login",
        headers: { origin: WEB_URL, "content-type": "application/json" },
        payload: "{kaputt",
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        error: { code: "BAD_REQUEST", message: expect.any(String) },
      });
    });
  });
});
