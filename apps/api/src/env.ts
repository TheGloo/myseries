import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { DEFAULT_ALERTS_TIMEZONE, isValidTimeZone } from "./alerts/dates.js";

/** Obergrenze für ALERTS_INTERVAL_MINUTES (1 Woche; setInterval erlaubt höchstens ~24,8 Tage). */
const MAX_ALERTS_INTERVAL_MINUTES = 7 * 24 * 60;

/** Fastify-Option `trustProxy`: true/false, Anzahl Hops oder Liste von IPs/CIDRs. */
export type TrustProxy = boolean | number | string[];

export function parseTrustProxy(value: string): TrustProxy {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "false") return false;
  if (trimmed === "true") return true;
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  return trimmed
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().min(1).default("0.0.0.0"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: z.url({ error: "muss eine gültige URL sein" }),
  /** Origin des Frontends; POST/PATCH/DELETE mit anderem Origin werden abgelehnt (CSRF). */
  WEB_URL: z.url({ error: "muss eine gültige URL sein" }).default("http://localhost:3000"),
  /** Secure-Flag am Session-Cookie; nur für lokale Entwicklung über HTTP auf "false" setzen. */
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  /** Hinter einem Reverse Proxy setzen, damit request.ip (Rate-Limits) stimmt. */
  TRUST_PROXY: z.string().default("false").transform(parseTrustProxy),
  /**
   * Gemeinsames Secret mit dem Web-Proxy (mind. 32 Zeichen, gleicher Wert wie im Web). Nur
   * Requests mit passendem x-myseries-proxy-secret dürfen die Client-IP per
   * x-myseries-client-ip vorgeben (Rate-Limits). Ohne Angabe wird der Header ignoriert.
   */
  PROXY_SECRET: optionalString().pipe(
    z.string().min(32, { error: "muss mindestens 32 Zeichen lang sein" }).optional(),
  ),
  /** TMDB-API-Key (v3-Key oder v4-Read-Access-Token). Pflicht ausser bei NODE_ENV=test. */
  TMDB_API_KEY: z.string().trim().min(1).optional(),
  TMDB_LANGUAGE: z
    .string()
    .regex(/^[a-z]{2}(-[A-Z]{2})?$/, { error: "muss z. B. de-DE sein" })
    .default("de-DE"),
  /** Region (ISO 3166-1) für Kino- und Digitaltermine; Fallback DE, dann US. */
  TMDB_REGION: z
    .string()
    .regex(/^[A-Z]{2}$/, { error: "muss ein Ländercode wie CH sein" })
    .default("CH"),
  /** Gültigkeit zwischengespeicherter Katalogdaten (Title.fetchedAt) in Stunden. */
  TITLE_CACHE_TTL_HOURS: z.coerce.number().positive().max(8760).default(24),
  /**
   * Mail-Versand: "smtp" (nodemailer, SMTP_*) oder "console" (nur Ausgabe, Entwicklung).
   * Default "console" gilt nur ausserhalb von production; dort muss "smtp" gesetzt sein, weil
   * "console" Mails samt Reset- und Abmelde-Tokens ins Log schreibt.
   */
  MAIL_TRANSPORT: z.enum(["smtp", "console"]).optional(),
  SMTP_HOST: optionalString(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  /** TLS ab Verbindungsbeginn; ohne Angabe nur bei Port 465. */
  SMTP_SECURE: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === "true")),
  SMTP_USER: optionalString(),
  SMTP_PASS: optionalString(),
  SMTP_FROM: z.string().trim().min(1).default("MySeries <no-reply@localhost>"),
  /** Alerts-Scheduler im Worker aktiv (Fan-out und Erinnerungen). */
  ALERTS_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  /** Abstand zwischen zwei Alerts-Läufen in Minuten (zusätzlich nach jedem Tracker-Lauf). */
  ALERTS_INTERVAL_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_ALERTS_INTERVAL_MINUTES)
    .default(60),
  /** IANA-Zeitzone für «heute» bei Erinnerungen. */
  ALERTS_TIMEZONE: z
    .string()
    .trim()
    .refine(isValidTimeZone, { error: "muss eine IANA-Zeitzone wie Europe/Zurich sein" })
    .default(DEFAULT_ALERTS_TIMEZONE),
  /**
   * Schlüssel für die HMAC-signierten Abmeldelinks in Alert-Mails (mind. 32 Zeichen). Pflicht in
   * production; sonst gilt ein fester Entwicklungsschlüssel (siehe alerts/unsubscribe.ts).
   */
  ALERTS_UNSUBSCRIBE_SECRET: optionalString().pipe(
    z.string().min(32, { error: "muss mindestens 32 Zeichen lang sein" }).optional(),
  ),
});

function optionalString() {
  return z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === "" ? undefined : value));
}

/** Regeln, die von mehreren Variablen abhängen (z. B. TMDB-Key nur ausserhalb von Tests Pflicht). */
const envSchemaWithRules = envSchema.superRefine((env, ctx) => {
  if (env.NODE_ENV !== "test" && env.TMDB_API_KEY === undefined) {
    ctx.addIssue({ code: "custom", path: ["TMDB_API_KEY"], message: "fehlt" });
  }
  if (env.NODE_ENV === "production" && env.MAIL_TRANSPORT !== "smtp") {
    ctx.addIssue({
      code: "custom",
      path: ["MAIL_TRANSPORT"],
      message: "in production nur smtp erlaubt",
      params: {
        reason:
          env.MAIL_TRANSPORT === "console"
            ? "MAIL_TRANSPORT=console ist in Produktion nicht erlaubt (Mails samt Reset- und Abmelde-Tokens landen im Log), MAIL_TRANSPORT=smtp setzen und SMTP_* konfigurieren"
            : "fehlt (in Produktion Pflicht), MAIL_TRANSPORT=smtp setzen und SMTP_* konfigurieren",
      },
    });
  }
  if (env.MAIL_TRANSPORT === "smtp" && env.SMTP_HOST === undefined) {
    ctx.addIssue({ code: "custom", path: ["SMTP_HOST"], message: "fehlt" });
  }
  if (env.NODE_ENV === "production" && env.ALERTS_UNSUBSCRIBE_SECRET === undefined) {
    ctx.addIssue({ code: "custom", path: ["ALERTS_UNSUBSCRIBE_SECRET"], message: "fehlt" });
  }
});

export type Env = Omit<z.infer<typeof envSchema>, "MAIL_TRANSPORT"> & {
  MAIL_TRANSPORT: "smtp" | "console";
};

export class EnvValidationError extends Error {
  override readonly name = "EnvValidationError";
}

/**
 * Validiert die Umgebungsvariablen. Die Fehlermeldung nennt nur Variablennamen
 * und Gründe, niemals die Werte (Secrets dürfen nicht geloggt werden).
 */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchemaWithRules.safeParse(source);
  if (result.success) {
    // Default "console" erst nach der Validierung, damit production ihn nie stillschweigend erhält.
    return { ...result.data, MAIL_TRANSPORT: result.data.MAIL_TRANSPORT ?? "console" };
  }
  const details = result.error.issues
    .map((issue) => {
      const name = issue.path.join(".") || "(unbekannt)";
      const value = source[name];
      // Eigene Begründung nur aus Regeln in envSchemaWithRules (enthält nie Werte).
      const explicitReason: unknown = issue.code === "custom" ? issue.params?.reason : undefined;
      const reason =
        typeof explicitReason === "string"
          ? explicitReason
          : value === undefined || value.trim() === ""
            ? "fehlt (Pflichtvariable)"
            : "ungültiger Wert";
      return `  - ${name}: ${reason}`;
    })
    .join("\n");
  throw new EnvValidationError(`Ungültige Umgebungsvariablen:\n${details}`);
}

/**
 * Lädt die .env im Repo-Root, falls vorhanden. Bereits gesetzte Variablen
 * werden nicht überschrieben. Funktioniert aus src/ (tsx) und dist/ (node).
 */
export function loadDotEnvFile(): void {
  const path = fileURLToPath(new URL("../../../.env", import.meta.url));
  if (existsSync(path)) {
    process.loadEnvFile(path);
  }
}

/** Lädt und validiert die Umgebung; bei Fehler klare Meldung und Exit-Code 1. */
export function loadEnvOrExit(): Env {
  loadDotEnvFile();
  try {
    return loadEnv();
  } catch (error) {
    if (error instanceof EnvValidationError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}
