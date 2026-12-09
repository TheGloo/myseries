import { getPrisma } from "@myseries/db";
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { type MailMessage, MemoryMailer } from "../mail/mailer.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import { SESSION_COOKIE_NAME, hashToken } from "./session.js";

const WEB_URL = "http://localhost:3000";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); lokal ohne DB übersprungen.
const dbReady = await requireDatabaseInCi(prisma);

const alice = {
  email: "alice@example.com",
  username: "alice",
  password: "altes-passwort-123",
};
const NEW_PASSWORD = "neues-passwort-456";

let app: FastifyInstance;
let mailer: MemoryMailer;

function post(url: string, payload?: unknown, extra: Partial<InjectOptions> = {}) {
  return app.inject({
    method: "POST",
    url,
    headers: { origin: WEB_URL, "content-type": "application/json", ...extra.headers },
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
    cookies: extra.cookies,
  });
}

function sessionToken(response: LightMyRequestResponse): string {
  const cookie = response.cookies.find((c) => c.name === SESSION_COOKIE_NAME);
  if (!cookie) throw new Error("Kein Session-Cookie");
  return cookie.value;
}

function me(token: string) {
  return app.inject({ method: "GET", url: "/auth/me", cookies: { [SESSION_COOKIE_NAME]: token } });
}

function tokenFromMail(mail: MailMessage | undefined): string {
  const match = /\/passwort-neu\?token=([A-Za-z0-9_-]+)/.exec(mail?.text ?? "");
  if (!match?.[1]) throw new Error("Kein Reset-Link in der Mail");
  return match[1];
}

async function requestToken(email = alice.email): Promise<string> {
  mailer.clear();
  const response = await post("/auth/password-reset/request", { email });
  expect(response.statusCode).toBe(202);
  expect(mailer.sent).toHaveLength(1);
  return tokenFromMail(mailer.sent[0]);
}

describe.skipIf(!dbReady)("Passwort-Reset (mit Test-DB)", () => {
  beforeEach(async () => {
    await resetDatabase();
    mailer = new MemoryMailer();
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true }, mailer });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("POST /auth/password-reset/request", () => {
    it("antwortet für bekannte und unbekannte E-Mail identisch mit 202", async () => {
      await post("/auth/register", alice);

      const known = await post("/auth/password-reset/request", { email: "Alice@Example.com" });
      const unknown = await post("/auth/password-reset/request", { email: "bob@example.com" });

      expect(known.statusCode).toBe(202);
      expect(unknown.statusCode).toBe(202);
      expect(known.body).toBe("");
      expect(unknown.body).toBe(known.body);
    });

    it("sendet bei bekannter E-Mail genau eine Mail mit Link, bei unbekannter keine", async () => {
      await post("/auth/register", alice);

      await post("/auth/password-reset/request", { email: "bob@example.com" });
      expect(mailer.sent).toHaveLength(0);

      await post("/auth/password-reset/request", { email: alice.email });
      expect(mailer.sent).toHaveLength(1);
      const mail = mailer.sent[0];
      expect(mail?.to).toBe(alice.email);
      expect(mail?.subject).toMatch(/Passwort/);
      expect(mail?.text).toMatch(
        new RegExp(`^${WEB_URL}/passwort-neu\\?token=[A-Za-z0-9_-]{43}$`, "m"),
      );
      expect(mail?.html).toContain(`${WEB_URL}/passwort-neu?token=`);
    });

    it("speichert das Token nur gehasht und 60 Minuten gültig", async () => {
      await post("/auth/register", alice);
      const before = Date.now();
      const token = await requestToken();

      const rows = await prisma.passwordResetToken.findMany();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.tokenHash).toBe(hashToken(token));
      expect(rows[0]?.tokenHash).not.toContain(token);
      expect(rows[0]?.usedAt).toBeNull();
      expect(Buffer.from(token, "base64url")).toHaveLength(32);
      const ttl = (rows[0]?.expiresAt.getTime() ?? 0) - before;
      expect(ttl).toBeGreaterThan(59 * 60 * 1000);
      expect(ttl).toBeLessThanOrEqual(60 * 60 * 1000 + 5_000);
    });

    it("invalidiert ältere offene Tokens bei einer neuen Anfrage", async () => {
      await post("/auth/register", alice);
      const first = await requestToken();
      await requestToken();

      const response = await post("/auth/password-reset/confirm", {
        token: first,
        password: NEW_PASSWORD,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("INVALID_TOKEN");
    });

    it("liefert trotzdem 202, wenn der Mailversand fehlschlägt", async () => {
      await app.close();
      app = buildApp({
        config: { webUrl: WEB_URL, cookieSecure: true },
        mailer: { send: () => Promise.reject(new Error("SMTP down")) },
      });
      await app.ready();
      await post("/auth/register", alice);

      const response = await post("/auth/password-reset/request", { email: alice.email });
      expect(response.statusCode).toBe(202);
    });

    it("liefert 429 nach 3 Anfragen pro E-Mail und Stunde", async () => {
      for (let i = 0; i < 3; i++) {
        const ok = await post("/auth/password-reset/request", { email: "x@example.com" });
        expect(ok.statusCode).toBe(202);
      }
      const blocked = await post("/auth/password-reset/request", { email: "X@example.com" });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error.code).toBe("RATE_LIMITED");
    });

    it("liefert 429 nach 5 Anfragen pro IP und Stunde", async () => {
      for (let i = 0; i < 5; i++) {
        const ok = await post("/auth/password-reset/request", { email: `user${i}@example.com` });
        expect(ok.statusCode).toBe(202);
      }
      const blocked = await post("/auth/password-reset/request", { email: "user9@example.com" });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error.code).toBe("RATE_LIMITED");
    });
  });

  describe("POST /auth/password-reset/confirm", () => {
    it("setzt mit gültigem Token das Passwort: neues Login ok, altes 401", async () => {
      await post("/auth/register", alice);
      const token = await requestToken();

      const response = await post("/auth/password-reset/confirm", {
        token,
        password: NEW_PASSWORD,
      });
      expect(response.statusCode).toBe(204);

      const oldLogin = await post("/auth/login", { email: alice.email, password: alice.password });
      expect(oldLogin.statusCode).toBe(401);
      const newLogin = await post("/auth/login", { email: alice.email, password: NEW_PASSWORD });
      expect(newLogin.statusCode).toBe(200);

      const row = await prisma.passwordResetToken.findUniqueOrThrow({
        where: { tokenHash: hashToken(token) },
      });
      expect(row.usedAt).not.toBeNull();
    });

    it("macht bestehende Sessions ungültig", async () => {
      const registered = await post("/auth/register", alice);
      const login = await post("/auth/login", { email: alice.email, password: alice.password });
      const sessions = [sessionToken(registered), sessionToken(login)];
      for (const session of sessions) {
        expect((await me(session)).statusCode).toBe(200);
      }

      const token = await requestToken();
      await post("/auth/password-reset/confirm", { token, password: NEW_PASSWORD });

      for (const session of sessions) {
        expect((await me(session)).statusCode).toBe(401);
      }
      expect(await prisma.session.count()).toBe(0);
    });

    it("lehnt ein verbrauchtes Token mit 400 ab", async () => {
      await post("/auth/register", alice);
      const token = await requestToken();
      const first = await post("/auth/password-reset/confirm", { token, password: NEW_PASSWORD });
      expect(first.statusCode).toBe(204);

      const second = await post("/auth/password-reset/confirm", {
        token,
        password: "noch-ein-passwort",
      });
      expect(second.statusCode).toBe(400);
      expect(second.json()).toEqual({
        error: { code: "INVALID_TOKEN", message: expect.any(String) },
      });
      const login = await post("/auth/login", { email: alice.email, password: NEW_PASSWORD });
      expect(login.statusCode).toBe(200);
    });

    it("lehnt ein abgelaufenes Token mit 400 ab", async () => {
      await post("/auth/register", alice);
      const token = await requestToken();
      await prisma.passwordResetToken.updateMany({
        data: { expiresAt: new Date(Date.now() - 1000) },
      });

      const response = await post("/auth/password-reset/confirm", {
        token,
        password: NEW_PASSWORD,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("INVALID_TOKEN");
      const login = await post("/auth/login", { email: alice.email, password: alice.password });
      expect(login.statusCode).toBe(200);
    });

    it("lehnt ein unbekanntes Token mit 400 ab", async () => {
      const response = await post("/auth/password-reset/confirm", {
        token: "A".repeat(43),
        password: NEW_PASSWORD,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("INVALID_TOKEN");
    });

    it("verlangt ein neues Passwort mit mindestens 10 Zeichen", async () => {
      await post("/auth/register", alice);
      const token = await requestToken();

      const response = await post("/auth/password-reset/confirm", {
        token,
        password: "123456789",
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("VALIDATION_ERROR");
      const row = await prisma.passwordResetToken.findFirstOrThrow();
      expect(row.usedAt).toBeNull();
    });

    it("liefert 429 nach 10 Bestätigungen pro IP in 15 Minuten", async () => {
      for (let i = 0; i < 10; i++) {
        const response = await post("/auth/password-reset/confirm", {
          token: `ungueltig-${i}`,
          password: NEW_PASSWORD,
        });
        expect(response.statusCode).toBe(400);
      }
      const blocked = await post("/auth/password-reset/confirm", {
        token: "ungueltig-x",
        password: NEW_PASSWORD,
      });
      expect(blocked.statusCode).toBe(429);
    });
  });
});
