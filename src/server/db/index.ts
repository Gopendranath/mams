import Database from "better-sqlite3";
import {
  drizzle,
  type BetterSQLite3Database,
} from "drizzle-orm/better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { getEnv } from "@/lib/env";
import * as schema from "./schema";

export type AppDatabase = BetterSQLite3Database<typeof schema>;

let sqlite: Database.Database | undefined;
let db: AppDatabase | undefined;

/**
 * Raw driver access: pragmas, tests, backup and maintenance only.
 * Application queries go through getDb().
 */
export function getSqlite(): Database.Database {
  if (!sqlite) {
    const { DATABASE_PATH } = getEnv();
    mkdirSync(dirname(DATABASE_PATH), { recursive: true });
    sqlite = new Database(DATABASE_PATH);
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("foreign_keys = ON");
    sqlite.pragma("busy_timeout = 5000");
    sqlite.pragma("synchronous = FULL");
  }
  return sqlite;
}

export function getDb(): AppDatabase {
  db ??= drizzle(getSqlite(), { schema });
  return db;
}

export function closeDb(): void {
  sqlite?.close();
  sqlite = undefined;
  db = undefined;
}
