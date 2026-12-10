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
const TMDB_API_KEY = "tmdb-geheimer-key";

describe("loadEnv", () => {
  it("setzt Defaults für optionale Variablen", () => {
    const env = loadEnv({ DATABASE_URL, TMDB_API_KEY });

    expect(env.PORT).toBe(3001);
    expect(env.HOST).toBe("0.0.0.0");
    expect(env.NODE_ENV).toBe("development");
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.WEB_URL).toBe("http://localhost:3000");
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.TRUST_PROXY).toBe(false);
    expect(env.TMDB_LANGUAGE).toBe("de-DE");
    expect(env.TMDB_API_KEY).toBe(TMDB_API_KEY);
    expect(env.TITLE_CACHE_TTL_HOURS).toBe(24);
    expect(env.TMDB_REGION).toBe("CH");
  });

  it("setzt Defaults für Alerts und validiert ALERTS_*", () => {
    const env = loadEnv({ DATABASE_URL, TMDB_API_KEY });
    expect(env.ALERTS_ENABLED).toBe(true);
    expect(env.ALERTS_INTERVAL_MINUTES).toBe(60);
    expect(env.ALERTS_TIMEZONE).toBe("Europe/Zurich");

    const custom = loadEnv({
      DATABASE_URL,
      TMDB_API_KEY,
      ALERTS_ENABLED: "false",
      ALERTS_INTERVAL_MINUTES: "15",
      ALERTS_TIMEZONE: "America/New_York",
    });
    expect(custom.ALERTS_ENABLED).toBe(false);
    expect(custom.ALERTS_INTERVAL_MINUTES).toBe(15);
    expect(custom.ALERTS_TIMEZONE).toBe("America/New_York");

    expect(() => loadEnv({ DATABASE_URL, TMDB_API_KEY, ALERTS_ENABLED: "ja" })).toThrowError(
      /ALERTS_ENABLED: ungültiger Wert/,
    );
    expect(() =>
      loadEnv({ DATABASE_URL, TMDB_API_KEY, ALERTS_INTERVAL_MINUTES: "0" }),
    ).toThrowError(/ALERTS_INTERVAL_MINUTES: ungültiger Wert/);
    expect(() =>
      loadEnv({ DATABASE_URL, TMDB_API_KEY, ALERTS_TIMEZONE: "Mars/Olympus" }),
    ).toThrowError(/ALERTS_TIMEZONE: ungültiger Wert/);
  });

  it("validiert TMDB_REGION", () => {
    expect(loadEnv({ DATABASE_URL, TMDB_API_KEY, TMDB_REGION: "DE" }).TMDB_REGION).toBe("DE");
    expect(() => loadEnv({ DATABASE_URL, TMDB_API_KEY, TMDB_REGION: "ch" })).toThrowError(
      /TMDB_REGION: ungültiger Wert/,
    );
  });

  it("übernimmt COOKIE_SECURE=false und WEB_URL", () => {
    const env = loadEnv({
      DATABASE_URL,
      TMDB_API_KEY,
      COOKIE_SECURE: "false",
      WEB_URL: "https://myseries.app",
    });
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.WEB_URL).toBe("https://myseries.app");
  });

  it("lehnt ungültige COOKIE_SECURE-Werte ab", () => {
    expect(() => loadEnv({ DATABASE_URL, TMDB_API_KEY, COOKIE_SECURE: "nein" })).toThrowError(
      /COOKIE_SECURE/,
    );
  });

  it("validiert TITLE_CACHE_TTL_HOURS", () => {
    expect(
      loadEnv({ DATABASE_URL, TMDB_API_KEY, TITLE_CACHE_TTL_HOURS: "6" }).TITLE_CACHE_TTL_HOURS,
    ).toBe(6);
    expect(() => loadEnv({ DATABASE_URL, TMDB_API_KEY, TITLE_CACHE_TTL_HOURS: "0" })).toThrowError(
      /TITLE_CACHE_TTL_HOURS: ungültiger Wert/,
    );
  });

  it("übernimmt PORT als Zahl", () => {
    expect(loadEnv({ DATABASE_URL, TMDB_API_KEY, PORT: "4010" }).PORT).toBe(4010);
  });

  it("verlangt TMDB_API_KEY ausserhalb von Tests", () => {
    expect(() => loadEnv({ DATABASE_URL })).toThrowError(/TMDB_API_KEY: fehlt/);
    expect(() => loadEnv({ DATABASE_URL, NODE_ENV: "production", TMDB_API_KEY: " " })).toThrowError(
      /TMDB_API_KEY: fehlt/,
    );
  });

  it("erlaubt fehlenden TMDB_API_KEY bei NODE_ENV=test", () => {
    const env = loadEnv({ DATABASE_URL, NODE_ENV: "test" });

    expect(env.TMDB_API_KEY).toBeUndefined();
  });

  it("validiert TMDB_LANGUAGE", () => {
    expect(loadEnv({ DATABASE_URL, TMDB_API_KEY, TMDB_LANGUAGE: "en-US" }).TMDB_LANGUAGE).toBe(
      "en-US",
    );
    expect(() => loadEnv({ DATABASE_URL, TMDB_API_KEY, TMDB_LANGUAGE: "deutsch" })).toThrowError(
      /TMDB_LANGUAGE: ungültiger Wert/,
    );
  });

  it("verlangt ALERTS_UNSUBSCRIBE_SECRET in production, ohne den Wert preiszugeben", () => {
    const production = {
      DATABASE_URL,
      TMDB_API_KEY,
      NODE_ENV: "production",
      MAIL_TRANSPORT: "smtp",
      SMTP_HOST: "smtp.example.com",
    };
    expect(() => loadEnv(production)).toThrowError(/ALERTS_UNSUBSCRIBE_SECRET: fehlt/);
    expect(() => loadEnv({ ...production, ALERTS_UNSUBSCRIBE_SECRET: " " })).toThrowError(
      /ALERTS_UNSUBSCRIBE_SECRET: fehlt/,
    );

    const tooShort = "zu-kurz-und-geheim";
    let message = "";
    try {
      loadEnv({ ...production, ALERTS_UNSUBSCRIBE_SECRET: tooShort });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/ALERTS_UNSUBSCRIBE_SECRET: ungültiger Wert/);
    expect(message).not.toContain(tooShort);

    const secret = "a".repeat(32);
    expect(
      loadEnv({ ...production, ALERTS_UNSUBSCRIBE_SECRET: secret }).ALERTS_UNSUBSCRIBE_SECRET,
    ).toBe(secret);
    expect(loadEnv({ DATABASE_URL, TMDB_API_KEY }).ALERTS_UNSUBSCRIBE_SECRET).toBeUndefined();
  });

  it("validiert PROXY_SECRET (optional, mind. 32 Zeichen), ohne den Wert preiszugeben", () => {
    expect(loadEnv({ DATABASE_URL, TMDB_API_KEY }).PROXY_SECRET).toBeUndefined();
    expect(loadEnv({ DATABASE_URL, TMDB_API_KEY, PROXY_SECRET: "" }).PROXY_SECRET).toBeUndefined();

    const tooShort = "b".repeat(31);
    let message = "";
    try {
      loadEnv({ DATABASE_URL, TMDB_API_KEY, PROXY_SECRET: tooShort });
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      message = (error as Error).message;
    }
    expect(message).toMatch(/PROXY_SECRET: ungültiger Wert/);
    expect(message).not.toContain(tooShort);

    const secret = "b".repeat(32);
    expect(loadEnv({ DATABASE_URL, TMDB_API_KEY, PROXY_SECRET: secret }).PROXY_SECRET).toBe(secret);
  });

  describe("MAIL_TRANSPORT", () => {
    const production = {
      DATABASE_URL,
      TMDB_API_KEY,
      NODE_ENV: "production",
      ALERTS_UNSUBSCRIBE_SECRET: "a".repeat(32),
    };

    it("verweigert MAIL_TRANSPORT=console in production mit verständlicher Meldung", () => {
      expect(() => loadEnv({ ...production, MAIL_TRANSPORT: "console" })).toThrowError(
        EnvValidationError,
      );
      expect(() => loadEnv({ ...production, MAIL_TRANSPORT: "console" })).toThrowError(
        /MAIL_TRANSPORT: MAIL_TRANSPORT=console ist in Produktion nicht erlaubt.*SMTP_\* konfigurieren/,
      );
    });

    it("fällt in production ohne MAIL_TRANSPORT nicht stillschweigend auf console zurück", () => {
      expect(() => loadEnv(production)).toThrowError(
        /MAIL_TRANSPORT: fehlt \(in Produktion Pflicht\), MAIL_TRANSPORT=smtp setzen/,
      );
      expect(() => loadEnv({ ...production, MAIL_TRANSPORT: "" })).toThrowError(/MAIL_TRANSPORT:/);
    });

    it("akzeptiert MAIL_TRANSPORT=smtp mit SMTP_* in production", () => {
      const env = loadEnv({
        ...production,
        MAIL_TRANSPORT: "smtp",
        SMTP_HOST: "smtp.example.com",
        SMTP_PORT: "587",
        SMTP_USER: "mailer",
        SMTP_PASS: "geheim",
      });
      expect(env.MAIL_TRANSPORT).toBe("smtp");
      expect(env.SMTP_HOST).toBe("smtp.example.com");
      expect(() => loadEnv({ ...production, MAIL_TRANSPORT: "smtp" })).toThrowError(
        /SMTP_HOST: fehlt/,
      );
    });

    it("erlaubt console in development und test, Default console", () => {
      expect(
        loadEnv({ DATABASE_URL, TMDB_API_KEY, NODE_ENV: "development", MAIL_TRANSPORT: "console" })
          .MAIL_TRANSPORT,
      ).toBe("console");
      expect(
        loadEnv({ DATABASE_URL, NODE_ENV: "test", MAIL_TRANSPORT: "console" }).MAIL_TRANSPORT,
      ).toBe("console");
      expect(loadEnv({ DATABASE_URL, TMDB_API_KEY }).MAIL_TRANSPORT).toBe("console");
      expect(loadEnv({ DATABASE_URL, NODE_ENV: "test" }).MAIL_TRANSPORT).toBe("console");
    });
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
