import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../app.js";
import { ApiError, rateLimitedError } from "./errors.js";

const SECRET_MESSAGE = "connect ECONNREFUSED postgres://admin:geheim@db.intern:5432/myseries";
const WEB_URL = "http://localhost:3000";

interface Setup {
  app: FastifyInstance;
  logs: Record<string, unknown>[];
}

/** Baut die App mit Testrouten und sammelt die JSON-Logzeilen. */
function setup(production: boolean): Setup {
  const logs: Record<string, unknown>[] = [];
  const app = buildApp({
    config: { production, webUrl: WEB_URL },
    logger: {
      level: "info",
      stream: {
        write: (line: string) => void logs.push(JSON.parse(line) as Record<string, unknown>),
      },
    },
  });

  void app.register(async (instance) => {
    instance.get("/test/boom", async () => {
      throw new Error(SECRET_MESSAGE);
    });
    instance.get("/test/boom-503", async () => {
      throw Object.assign(new Error(SECRET_MESSAGE), { statusCode: 503 });
    });
    instance.get("/test/tmdb", async () => {
      throw new ApiError(502, "TMDB_UNAVAILABLE", "TMDB ist nicht erreichbar.");
    });
    instance.get("/test/validation", async (request) => {
      return z.object({ name: z.string().min(1) }).parse(request.query);
    });
    instance.get("/test/auth", { preHandler: instance.requireAuth }, async () => ({ ok: true }));
    instance.get("/test/forbidden", async () => {
      throw new ApiError(403, "FORBIDDEN", "Kein Zugriff.");
    });
    instance.get(
      "/test/limited",
      {
        config: {
          rateLimit: { max: 1, timeWindow: 60_000, errorResponseBuilder: () => rateLimitedError() },
        },
      },
      async () => ({ ok: true }),
    );
    instance.post("/test/echo", async (request) => request.body);
  });

  return { app, logs };
}

describe("zentraler Error-Handler", () => {
  let current: Setup | undefined;

  afterEach(async () => {
    await current?.app.close();
    current = undefined;
  });

  describe("unerwartete Fehler (>= 500)", () => {
    it("gibt in production weder message noch stack preis und loggt mit reqId", async () => {
      current = setup(true);
      const response = await current.app.inject({ method: "GET", url: "/test/boom" });

      expect(response.statusCode).toBe(500);
      const body = response.json<Record<string, unknown>>();
      expect(body).toEqual({ error: "internal_error", requestId: expect.any(String) });
      expect(body).not.toHaveProperty("message");
      expect(body).not.toHaveProperty("stack");
      expect(response.body).not.toContain("geheim");
      expect(response.body).not.toContain("ECONNREFUSED");

      const entry = current.logs.find((line) => line.level === 50);
      expect(entry).toBeDefined();
      expect(entry?.reqId).toBe(body.requestId);
      expect((entry?.err as { message?: string } | undefined)?.message).toBe(SECRET_MESSAGE);
    });

    it("behält einen gesetzten 5xx-Status und verbirgt auch dort die message", async () => {
      current = setup(true);
      const response = await current.app.inject({ method: "GET", url: "/test/boom-503" });

      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({ error: "internal_error", requestId: expect.any(String) });
    });

    it("gibt ausserhalb von production die message mit, aber nie den stack", async () => {
      current = setup(false);
      const response = await current.app.inject({ method: "GET", url: "/test/boom" });

      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({
        error: "internal_error",
        requestId: expect.any(String),
        message: SECRET_MESSAGE,
      });
    });

    it("lässt bewusst geworfene ApiErrors mit 5xx (TMDB_UNAVAILABLE) unverändert", async () => {
      current = setup(true);
      const response = await current.app.inject({ method: "GET", url: "/test/tmdb" });

      expect(response.statusCode).toBe(502);
      expect(response.json()).toEqual({
        error: { code: "TMDB_UNAVAILABLE", message: "TMDB ist nicht erreichbar." },
      });
    });
  });

  describe("Client-Fehler (< 500) unverändert, auch in production", () => {
    it("Validierungsfehler: 400 VALIDATION_ERROR mit details", async () => {
      current = setup(true);
      const response = await current.app.inject({ method: "GET", url: "/test/validation" });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        error: {
          code: "VALIDATION_ERROR",
          message: "Die Eingaben sind ungültig.",
          details: [{ path: "name", message: expect.any(String) }],
        },
      });
    });

    it("ungültiges JSON: 400 BAD_REQUEST", async () => {
      current = setup(true);
      const response = await current.app.inject({
        method: "POST",
        url: "/test/echo",
        headers: { origin: WEB_URL, "content-type": "application/json" },
        payload: "{kaputt",
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        error: { code: "BAD_REQUEST", message: expect.any(String) },
      });
    });

    it("404: NOT_FOUND mit Route", async () => {
      current = setup(true);
      const response = await current.app.inject({ method: "GET", url: "/gibt-es-nicht" });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({
        error: { code: "NOT_FOUND", message: "Route GET /gibt-es-nicht nicht gefunden." },
      });
    });

    it("401: UNAUTHENTICATED", async () => {
      current = setup(true);
      const response = await current.app.inject({ method: "GET", url: "/test/auth" });

      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({
        error: { code: "UNAUTHENTICATED", message: "Nicht angemeldet." },
      });
    });

    it("403: fachlicher Code und message", async () => {
      current = setup(true);
      const forbidden = await current.app.inject({ method: "GET", url: "/test/forbidden" });
      expect(forbidden.statusCode).toBe(403);
      expect(forbidden.json()).toEqual({ error: { code: "FORBIDDEN", message: "Kein Zugriff." } });

      // CSRF-Schutz ohne Origin-Header.
      const csrf = await current.app.inject({ method: "POST", url: "/test/echo", payload: {} });
      expect(csrf.statusCode).toBe(403);
      expect(csrf.json()).toEqual({
        error: { code: "INVALID_ORIGIN", message: "Ungültiger oder fehlender Origin." },
      });
    });

    it("429: RATE_LIMITED", async () => {
      current = setup(true);
      expect((await current.app.inject({ method: "GET", url: "/test/limited" })).statusCode).toBe(
        200,
      );
      const response = await current.app.inject({ method: "GET", url: "/test/limited" });

      expect(response.statusCode).toBe(429);
      expect(response.json()).toEqual({
        error: {
          code: "RATE_LIMITED",
          message: "Zu viele Anfragen. Bitte versuche es später erneut.",
        },
      });
    });
  });
});
