import { loadDotEnvFile } from "../env.js";

// Lokal: DATABASE_URL aus der .env im Repo-Root (bereits gesetzte Variablen, z. B. in CI, haben Vorrang).
loadDotEnvFile();
