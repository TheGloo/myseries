import { describe, expect, it } from "vitest";
import { EnvValidationError, loadEnv } from "./env.js";

const DATABASE_URL = "postgresql://user:geheim@localhost:5432/myseries";

describe("loadEnv", () => {
  it("setzt Defaults für optionale Variablen", () => {
    const env = loadEnv({ DATABASE_URL });

    expect(env.PORT).toBe(3001);
    expect(env.HOST).toBe("0.0.0.0");
    expect(env.NODE_ENV).toBe("development");
    expect(env.LOG_LEVEL).toBe("info");
  });

  it("übernimmt PORT als Zahl", () => {
    expect(loadEnv({ DATABASE_URL, PORT: "4010" }).PORT).toBe(4010);
  });

  it("meldet fehlende Pflichtvariablen mit Namen", () => {
    expect(() => loadEnv({})).toThrowError(EnvValidationError);
    expect(() => loadEnv({})).toThrowError(/DATABASE_URL: fehlt/);
  });

  it("gibt bei ungültigen Werten keine Werte preis", () => {
    const secret = "kein-url-aber-geheim";
    let message = "";
    try {
      loadEnv({ DATABASE_URL: secret, PORT: "abc" });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toMatch(/DATABASE_URL: ungültiger Wert/);
    expect(message).toMatch(/PORT: ungültiger Wert/);
    expect(message).not.toContain(secret);
  });
});
