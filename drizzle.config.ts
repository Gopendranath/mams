import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { defineConfig } from "drizzle-kit";

const databasePath = process.env.DATABASE_PATH ?? "./data/dev.db";

// Drizzle Kit opens the SQLite file directly with better-sqlite3, which does
// not create missing parent folders. The app runtime creates them; do the same
// here so `pnpm db:migrate` works on a fresh checkout.
mkdirSync(dirname(resolve(databasePath)), { recursive: true });

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: databasePath,
  },
  strict: true,
  verbose: true,
});
