import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Sqlite from "better-sqlite3";
import {
  type BetterSQLite3Database,
  drizzle,
} from "drizzle-orm/better-sqlite3";
import { getEnv } from "@/lib/env";
import * as schema from "./schema";

export type Database = BetterSQLite3Database<typeof schema>;
/** Backwards-compatible alias used by the initial application base. */
export type AppDatabase = Database;

interface DbGlobal {
  sqlite?: Sqlite.Database;
  db?: Database;
}

// In non-production the connection is cached on globalThis so Next.js hot
// reload never opens a second handle to the same file.
const globalForDb = globalThis as typeof globalThis & {
  __mamsDb?: DbGlobal;
};

function cache(): DbGlobal {
  globalForDb.__mamsDb ??= {};
  return globalForDb.__mamsDb;
}

let sqlite: Sqlite.Database | undefined;
let db: Database | undefined;

/**
 * Raw driver access: PRAGMAs, tests, backup and maintenance only.
 * Application queries go through `getDb()`.
 */
export function getSqlite(): Sqlite.Database {
  const env = getEnv();
  const store = env.NODE_ENV === "production" ? undefined : cache();
  if (store?.sqlite) return store.sqlite;
  if (sqlite) return sqlite;

  const parent = dirname(env.DATABASE_PATH);
  if (env.NODE_ENV === "production") {
    if (!existsSync(parent)) {
      throw new Error(`Database directory does not exist: ${parent}`);
    }
  } else {
    mkdirSync(parent, { recursive: true });
  }

  const connection = new Sqlite(env.DATABASE_PATH);
  connection.pragma("journal_mode = WAL");
  connection.pragma("foreign_keys = ON");
  connection.pragma("synchronous = FULL");
  connection.pragma("busy_timeout = 5000");

  sqlite = connection;
  if (store) store.sqlite = connection;
  return connection;
}

export function getDb(): Database {
  const env = getEnv();
  const store = env.NODE_ENV === "production" ? undefined : cache();
  if (store?.db) return store.db;
  if (db) return db;
  const instance = drizzle(getSqlite(), { schema });
  db = instance;
  if (store) store.db = instance;
  return instance;
}

/** Closes the singleton connection. Idempotent. */
export function closeDb(): void {
  const store = cache();
  (store.sqlite ?? sqlite)?.close();
  store.sqlite = undefined;
  store.db = undefined;
  sqlite = undefined;
  db = undefined;
}
