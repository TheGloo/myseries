import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    setupFiles: ["src/test/setup.ts"],
    // Integrationstests teilen sich eine Datenbank und setzen sie zurück: nicht parallel.
    fileParallelism: false,
  },
});
