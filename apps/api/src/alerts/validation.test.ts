import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../app.js";
import {
  preferencesBodySchema,
  titleAlertSettingsBodySchema,
  titleParamsSchema,
} from "./routes.js";

// Diese Tests brauchen keine Datenbank: Ohne Session-Cookie weist requireAuth vor jedem
// DB-Zugriff ab, und die Validierung wird direkt an den Zod-Schemas geprüft.

const WEB_URL = "http://localhost:3000";

describe("Alert-Routen ohne Session (ohne DB)", () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = buildApp({ config: { webUrl: WEB_URL, cookieSecure: true } });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it.each([
    ["GET", "/alerts/preferences"],
    ["PUT", "/alerts/preferences"],
    ["GET", "/titles/tv-1399/alert-settings"],
    ["PUT", "/titles/tv-1399/alert-settings"],
    ["DELETE", "/titles/tv-1399/alert-settings"],
  ] as const)("%s %s liefert 401", async (method, url) => {
    const response = await app.inject({
      method,
      url,
      headers: method === "GET" ? {} : { origin: WEB_URL, "content-type": "application/json" },
      payload: method === "PUT" ? JSON.stringify({}) : undefined,
    });
    expect(response.statusCode).toBe(401);
    expect(response.json().error.code).toBe("UNAUTHENTICATED");
  });

  it.each([
    ["PUT", "/alerts/preferences"],
    ["PUT", "/titles/tv-1399/alert-settings"],
    ["DELETE", "/titles/tv-1399/alert-settings"],
  ] as const)("%s %s ohne gültigen Origin liefert 403", async (method, url) => {
    const response = await app.inject({
      method,
      url,
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      payload: JSON.stringify({}),
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe("INVALID_ORIGIN");
  });
});

describe("Validierung der Alert-Einstellungen", () => {
  it.each([0, 30, null])("reminderDaysBefore %s ist gültig", (value) => {
    expect(preferencesBodySchema.safeParse({ reminderDaysBefore: value }).success).toBe(true);
  });

  it.each([-1, 31, 1.5, "3"])("reminderDaysBefore %s ist ungültig", (value) => {
    expect(preferencesBodySchema.safeParse({ reminderDaysBefore: value }).success).toBe(false);
  });

  it("lehnt unbekannte Felder und falsche Typen ab", () => {
    expect(preferencesBodySchema.safeParse({ foo: true }).success).toBe(false);
    expect(preferencesBodySchema.safeParse({ newSeason: "ja" }).success).toBe(false);
    expect(preferencesBodySchema.safeParse({ emailEnabled: null }).success).toBe(false);
  });

  it("Titel-Overrides erlauben null, enabled nicht", () => {
    expect(titleAlertSettingsBodySchema.safeParse({ newSeason: null }).success).toBe(true);
    expect(titleAlertSettingsBodySchema.safeParse({ enabled: null }).success).toBe(false);
  });

  it("reminderDaysBefore pro Titel nur mit reminderOverride=true", () => {
    const ok = titleAlertSettingsBodySchema.safeParse({
      reminderOverride: true,
      reminderDaysBefore: 5,
    });
    expect(ok.success).toBe(true);
    expect(titleAlertSettingsBodySchema.safeParse({ reminderDaysBefore: 5 }).success).toBe(false);
    expect(
      titleAlertSettingsBodySchema.safeParse({ reminderOverride: false, reminderDaysBefore: null })
        .success,
    ).toBe(false);
    expect(
      titleAlertSettingsBodySchema.safeParse({ reminderOverride: true, reminderDaysBefore: 31 })
        .success,
    ).toBe(false);
  });

  it.each(["tv-1399", "movie-603"])("Titel-ID %s ist gültig", (id) => {
    expect(titleParamsSchema.safeParse({ id }).success).toBe(true);
  });

  it.each(["1399", "tv-0", "show-1"])("Titel-ID %s ist ungültig", (id) => {
    expect(titleParamsSchema.safeParse({ id }).success).toBe(false);
  });
});
