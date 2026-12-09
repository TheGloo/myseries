import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";
import { defineConfig } from "prisma/config";

const here = path.dirname(fileURLToPath(import.meta.url));

// Mit prisma.config.ts lädt Prisma .env nicht mehr automatisch.
// Zuerst packages/db/.env (optional), dann die zentrale .env im Repo-Root.
// Bereits gesetzte Umgebungsvariablen (z. B. in CI) haben Vorrang.
loadEnv({ path: path.join(here, ".env"), quiet: true });
loadEnv({ path: path.join(here, "..", "..", ".env"), quiet: true });

export default defineConfig({
  schema: path.join(here, "prisma", "schema.prisma"),
  migrations: {
    path: path.join(here, "prisma", "migrations"),
    seed: "tsx prisma/seed.ts",
  },
});
