import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    pool: "forks",
    setupFiles: ["./tests/setup/env.ts"],
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    // Integration tests open real SQLite databases; 5s is tight when the
    // whole suite runs with one worker per file.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
