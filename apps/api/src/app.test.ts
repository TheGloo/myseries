import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "./app.js";

describe("GET /health", () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it("liefert 200 und { status: 'ok' }", async () => {
    app = buildApp();
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("liefert 404 für unbekannte Routen", async () => {
    app = buildApp();
    const response = await app.inject({ method: "GET", url: "/gibt-es-nicht" });

    expect(response.statusCode).toBe(404);
  });
});

describe("@myseries/db", () => {
  it("lässt sich aus der API importieren", async () => {
    const db = await import("@myseries/db");
    expect(typeof db.getPrisma).toBe("function");
  });
});
