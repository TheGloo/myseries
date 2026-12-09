import { getPrisma } from "@myseries/db";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { requireDatabaseInCi, resetDatabase } from "../test/db.js";
import {
  DEV_UNSUBSCRIBE_SECRET,
  createUnsubscribeToken,
  resolveUnsubscribeSecret,
  unsubscribeLink,
  verifyUnsubscribeToken,
} from "./unsubscribe.js";

const WEB_URL = "http://localhost:3000";
const SECRET = "test-secret-fuer-abmeldelinks-0123456789";
const prisma = getPrisma();

// Integrationstests gegen die Test-DB (DATABASE_URL, migriert); siehe auth.test.ts.
const dbReady = await requireDatabaseInCi(prisma);

describe("Abmeldetoken", () => {
  it("ist für dieselbe User-ID gültig und liefert sie zurück", () => {
    const token = createUnsubscribeToken(SECRET, "ckuser123");
    expect(token.startsWith("ckuser123.")).toBe(true);
    expect(verifyUnsubscribeToken(SECRET, token)).toBe("ckuser123");
  });

  it("lehnt manipulierte Tokens ab", () => {
    const token = createUnsubscribeToken(SECRET, "ckuser123");
    const [, signature = ""] = token.split(".");
    const flipped = `${signature.slice(0, -2)}${signature.endsWith("AA") ? "BA" : "AA"}`;

    expect(verifyUnsubscribeToken(SECRET, `ckuser124.${signature}`)).toBeNull();
    expect(verifyUnsubscribeToken(SECRET, `ckuser123.${flipped}`)).toBeNull();
    expect(verifyUnsubscribeToken(SECRET, `ckuser123.${signature.slice(1)}`)).toBeNull();
    expect(verifyUnsubscribeToken(SECRET, "ckuser123")).toBeNull();
    expect(verifyUnsubscribeToken(SECRET, `.${signature}`)).toBeNull();
    expect(verifyUnsubscribeToken(SECRET, "")).toBeNull();
    expect(verifyUnsubscribeToken(`${SECRET}-anders`, token)).toBeNull();
  });

  it("verwendet ausserhalb von production den Entwicklungsschlüssel", () => {
    expect(resolveUnsubscribeSecret(undefined)).toBe(DEV_UNSUBSCRIBE_SECRET);
    expect(resolveUnsubscribeSecret(SECRET)).toBe(SECRET);
  });

  it("baut den Link zur Abmeldeseite", () => {
    expect(unsubscribeLink(`${WEB_URL}/`, "abc.def")).toBe(
      `${WEB_URL}/email-abmelden?token=abc.def`,
    );
  });
});

describe("POST /alerts/unsubscribe", () => {
  let app: FastifyInstance;
  let logs: string[];

  function unsubscribe(token: unknown, ip = "203.0.113.7") {
    return app.inject({
      method: "POST",
      url: "/alerts/unsubscribe",
      headers: { origin: WEB_URL, "content-type": "application/json" },
      payload: JSON.stringify({ token }),
      remoteAddress: ip,
    });
  }

  beforeEach(async () => {
    logs = [];
    app = buildApp({
      config: { webUrl: WEB_URL, cookieSecure: true, unsubscribeSecret: SECRET },
      prisma,
      logger: { level: "trace", stream: { write: (line: string) => logs.push(line) } },
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it("lehnt ein manipuliertes Token mit 400 ab, ohne Token oder Secret zu loggen", async () => {
    const token = `${createUnsubscribeToken(SECRET, "ckuser123").slice(0, -3)}xyz`;
    const response = await unsubscribe(token);

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe("INVALID_TOKEN");
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join("\n")).not.toContain(token);
    expect(logs.join("\n")).not.toContain(SECRET);
  });

  it("lehnt fehlende oder falsch typisierte Tokens mit 400 ab", async () => {
    expect((await unsubscribe(undefined)).statusCode).toBe(400);
    expect((await unsubscribe(42)).statusCode).toBe(400);
    expect((await unsubscribe("x".repeat(500))).statusCode).toBe(400);
  });

  it("liefert 429 nach 10 Anfragen pro IP in 15 Minuten", async () => {
    for (let i = 0; i < 10; i++) {
      expect((await unsubscribe(`ungueltig-${i}`)).statusCode).toBe(400);
    }
    const blocked = await unsubscribe("ungueltig-x");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe("RATE_LIMITED");

    // Andere IP ist nicht betroffen.
    expect((await unsubscribe("ungueltig-y", "203.0.113.8")).statusCode).toBe(400);
  });

  describe.skipIf(!dbReady)("mit Test-DB", () => {
    beforeEach(async () => {
      await resetDatabase();
    });

    afterAll(async () => {
      await prisma.$disconnect();
    });

    async function createUser(emailEnabled?: boolean): Promise<string> {
      const user = await prisma.user.create({
        data: {
          email: "alice@example.com",
          username: "alice",
          displayName: "Alice",
          passwordHash: "!",
          alertPreferences:
            emailEnabled === undefined
              ? undefined
              : { create: { emailEnabled, newEpisode: false } },
        },
        select: { id: true },
      });
      return user.id;
    }

    it("setzt mit gültigem Token emailEnabled=false (ohne bestehende Einstellungen)", async () => {
      const userId = await createUser();
      const token = createUnsubscribeToken(SECRET, userId);

      const response = await unsubscribe(token);

      expect(response.statusCode).toBe(204);
      const prefs = await prisma.userAlertPreferences.findUniqueOrThrow({ where: { userId } });
      expect(prefs.emailEnabled).toBe(false);
      expect(prefs.newEpisode).toBe(true);
      expect(logs.join("\n")).not.toContain(token);
      expect(logs.join("\n")).not.toContain(SECRET);
    });

    it("lässt übrige Einstellungen unverändert und ist wiederholbar", async () => {
      const userId = await createUser(true);
      const token = createUnsubscribeToken(SECRET, userId);

      expect((await unsubscribe(token)).statusCode).toBe(204);
      expect((await unsubscribe(token)).statusCode).toBe(204);

      const prefs = await prisma.userAlertPreferences.findUniqueOrThrow({ where: { userId } });
      expect(prefs.emailEnabled).toBe(false);
      expect(prefs.newEpisode).toBe(false);
    });

    it("lehnt ein Token für einen nicht (mehr) existierenden User mit 400 ab", async () => {
      const response = await unsubscribe(createUnsubscribeToken(SECRET, "ckgeloescht"));
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("INVALID_TOKEN");
    });
  });
});
