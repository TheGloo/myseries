import { describe, expect, it } from "vitest";
import { EnvValidationError, loadEnv, parseTrustProxy } from "./env.js";

describe("parseTrustProxy", () => {
  it("versteht Boolean, Hop-Anzahl und IP-Listen", () => {
    expect(parseTrustProxy("false")).toBe(false);
    expect(parseTrustProxy("")).toBe(false);
    expect(parseTrustProxy("true")).toBe(true);
    expect(parseTrustProxy("1")).toBe(1);
    expect(parseTrustProxy("10.0.0.0/8, 127.0.0.1")).toEqual(["10.0.0.0/8", "127.0.0.1"]);
  });
});

const DATABASE_URL = "postgresql://user:geheim@localhost:5432/myseries";

describe("loadEnv", () => {
  it("setzt Defaults für optionale Variablen", () => {
    const env = loadEnv({ DATABASE_URL });

    expect(env.PORT).toBe(3001);
    expect(env.HOST).toBe("0.0.0.0");
    expect(env.NODE_ENV).toBe("development");
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.WEB_URL).toBe("http://localhost:3000");
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.TRUST_PROXY).toBe(false);
  });

  it("übernimmt COOKIE_SECURE=false und WEB_URL", () => {
    const env = loadEnv({ DATABASE_URL, COOKIE_SECURE: "false", WEB_URL: "https://myseries.app" });
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.WEB_URL).toBe("https://myseries.app");
  });

  it("lehnt ungültige COOKIE_SECURE-Werte ab", () => {
    expect(() => loadEnv({ DATABASE_URL, COOKIE_SECURE: "nein" })).toThrowError(/COOKIE_SECURE/);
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
