import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Absicherung der Railway-Konfiguration (Config-as-code im Repo-Root).
 * Prüft die Struktur gegen die genutzte Teilmenge von https://railway.com/railway.schema.json
 * (ohne Netzzugriff) und die Rollen der beiden Services.
 */

type RailwayConfig = {
  $schema?: unknown;
  build?: Record<string, unknown>;
  deploy?: Record<string, unknown>;
};

function readConfig(name: string): RailwayConfig {
  const url = new URL(`../../../${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as RailwayConfig;
}

const ALLOWED_TOP = ["$schema", "build", "deploy"];
const ALLOWED_BUILD = ["builder", "buildCommand", "watchPatterns"];
const ALLOWED_DEPLOY = [
  "startCommand",
  "preDeployCommand",
  "healthcheckPath",
  "healthcheckTimeout",
  "restartPolicyType",
  "restartPolicyMaxRetries",
];

describe.each(["railway.api.json", "railway.worker.json"])("%s", (name) => {
  const config = readConfig(name);

  it("verweist auf das Railway-Schema und nutzt nur bekannte Felder", () => {
    expect(config.$schema).toBe("https://railway.com/railway.schema.json");
    expect(Object.keys(config).every((key) => ALLOWED_TOP.includes(key))).toBe(true);
    expect(Object.keys(config.build ?? {}).every((key) => ALLOWED_BUILD.includes(key))).toBe(true);
    expect(Object.keys(config.deploy ?? {}).every((key) => ALLOWED_DEPLOY.includes(key))).toBe(
      true,
    );
  });

  it("baut mit gesperrtem Lockfile und startet neu bei Fehlern", () => {
    expect(config.build?.builder).toBe("RAILPACK");
    expect(config.build?.buildCommand).toMatch(
      // --prod=false: devDependencies (typescript, prisma) trotz NODE_ENV=production installieren.
      /^pnpm install --frozen-lockfile --prod=false && pnpm .*build$/,
    );
    expect(Array.isArray(config.build?.watchPatterns)).toBe(true);
    expect(config.deploy?.restartPolicyType).toBe("ON_FAILURE");
    expect(Number.isInteger(config.deploy?.restartPolicyMaxRetries)).toBe(true);
    expect(config.deploy?.restartPolicyMaxRetries).toBeGreaterThan(0);
  });
});

describe("Rollen der Services", () => {
  it("API migriert vor dem Deploy und hat einen Healthcheck", () => {
    const api = readConfig("railway.api.json");
    expect(api.deploy?.startCommand).toBe("pnpm --filter @myseries/api start");
    expect(api.deploy?.preDeployCommand).toEqual(["pnpm --filter @myseries/db migrate:deploy"]);
    expect(api.deploy?.healthcheckPath).toBe("/health");
    expect(api.deploy?.healthcheckTimeout).toBeGreaterThan(0);
  });

  it("Worker führt keine Migrationen aus und hat keinen Healthcheck", () => {
    const worker = readConfig("railway.worker.json");
    expect(worker.deploy?.startCommand).toBe("pnpm --filter @myseries/api start:worker");
    expect(worker.deploy).not.toHaveProperty("preDeployCommand");
    expect(worker.deploy).not.toHaveProperty("healthcheckPath");
    expect(worker.deploy).not.toHaveProperty("healthcheckTimeout");
    expect(JSON.stringify(worker)).not.toMatch(/migrate/);
  });
});
