import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import { changePasswordSchema, updatePrivacySchema, updateProfileSchema } from "./me.js";

// Diese Tests brauchen keine Datenbank: Ohne Session-Cookie weist requireAuth vor jedem
// DB-Zugriff ab, und die Validierung wird direkt an den Zod-Schemas geprüft.

const WEB_URL = "http://localhost:3000";

describe("/me ohne Session (ohne DB)", () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it.each([
    ["PATCH", "/me/profile", { displayName: "Alice" }],
    ["POST", "/me/password", { currentPassword: "x", newPassword: "ganz-neues-passwort" }],
  ] as const)("%s %s liefert 401", async (method, url, payload) => {
    const response = await app.inject({
      method,
      url,
      headers: { origin: WEB_URL, "content-type": "application/json" },
      payload: JSON.stringify(payload),
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("UNAUTHENTICATED");
  });
});

describe("updateProfileSchema", () => {
  it.each([
    "javascript:alert(1)",
    "http://example.com/a.png",
    "data:image/png;base64,AAAA",
    "keine-url",
    `https://example.com/${"a".repeat(2048)}`,
  ])("weist avatarUrl %s ab", (avatarUrl) => {
    expect(updateProfileSchema.safeParse({ avatarUrl }).success).toBe(false);
  });

  it("akzeptiert https-avatarUrl und null", () => {
    expect(updateProfileSchema.parse({ avatarUrl: "https://example.com/a.png" })).toEqual({
      avatarUrl: "https://example.com/a.png",
    });
    expect(updateProfileSchema.parse({ avatarUrl: null })).toEqual({ avatarUrl: null });
  });

  it("normalisiert username auf Kleinbuchstaben", () => {
    expect(updateProfileSchema.parse({ username: " Alice_1 " }).username).toBe("alice_1");
  });

  it.each(["ab", "a".repeat(31), "alice-1", "alice bob", "älice"])(
    "weist username %s ab",
    (username) => {
      expect(updateProfileSchema.safeParse({ username }).success).toBe(false);
    },
  );

  it("prüft displayName auf 1–50 Zeichen", () => {
    expect(updateProfileSchema.safeParse({ displayName: "   " }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ displayName: "a".repeat(51) }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ displayName: "a".repeat(50) }).success).toBe(true);
  });
});

describe("changePasswordSchema", () => {
  it("verlangt mindestens 10 Zeichen für das neue Passwort", () => {
    expect(
      changePasswordSchema.safeParse({ currentPassword: "alt", newPassword: "123456789" }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({ currentPassword: "alt", newPassword: "1234567890" }).success,
    ).toBe(true);
  });
});

describe("updatePrivacySchema", () => {
  it("akzeptiert leere und teilweise Eingaben", () => {
    expect(updatePrivacySchema.parse({})).toEqual({});
    expect(updatePrivacySchema.parse({ statsVisibility: "NOBODY" })).toEqual({
      statsVisibility: "NOBODY",
    });
  });

  it.each([
    { profileVisibility: "EVERYONE" },
    { watchlistVisibility: "public" },
    { statsVisibility: null },
    { username: "alice" },
  ])("lehnt %j ab", (input) => {
    expect(updatePrivacySchema.safeParse(input).success).toBe(false);
  });
});
