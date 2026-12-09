import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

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
});

/** Regeln, die von mehreren Variablen abhängen (z. B. TMDB-Key nur ausserhalb von Tests Pflicht). */
const envSchemaWithRules = envSchema.superRefine((env, ctx) => {
  if (env.NODE_ENV !== "test" && env.TMDB_API_KEY === undefined) {
    ctx.addIssue({ code: "custom", path: ["TMDB_API_KEY"], message: "fehlt" });
  }
});

export type Env = z.infer<typeof envSchema>;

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
    return result.data;
  }
  const details = result.error.issues
    .map((issue) => {
      const name = issue.path.join(".") || "(unbekannt)";
      const value = source[name];
      const reason =
        value === undefined || value.trim() === "" ? "fehlt (Pflichtvariable)" : "ungültiger Wert";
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
