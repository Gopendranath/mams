import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { closeDb, getDb, getSqlite } from "@/server/db";

/**
 * Builds the per-file SQLite database: committed migrations plus the
 * tables this worktree owns (idempotency_keys is pending the lead's migration
 * generation) and small probe tables for transaction tests.
 */
export function setupTestDatabase(): void {
  migrate(getDb(), { migrationsFolder: "./drizzle" });
  getSqlite().exec(`
    CREATE TABLE IF NOT EXISTS idempotency_keys (
      id text PRIMARY KEY NOT NULL,
      user_id text NOT NULL,
      endpoint text NOT NULL,
      key text NOT NULL,
      request_hash text NOT NULL,
      status_code integer NOT NULL,
      response_body text NOT NULL,
      request_id text NOT NULL,
      created_at text NOT NULL,
      expires_at text NOT NULL,
      FOREIGN KEY (user_id) REFERENCES user(id) ON UPDATE no action ON DELETE cascade,
      CONSTRAINT idempotency_keys_endpoint_check CHECK (length(endpoint) between 1 and 512),
      CONSTRAINT idempotency_keys_key_check CHECK (length(key) between 1 and 255),
      CONSTRAINT idempotency_keys_request_hash_check CHECK (length(request_hash) = 64),
      CONSTRAINT idempotency_keys_status_code_check CHECK (status_code between 200 and 299)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idempotency_keys_user_endpoint_key_uq
      ON idempotency_keys (user_id, endpoint, key);
    CREATE INDEX IF NOT EXISTS idempotency_keys_expires_at_idx
      ON idempotency_keys (expires_at);
    CREATE TABLE IF NOT EXISTS test_probe (
      id text PRIMARY KEY NOT NULL,
      value text
    );
    CREATE TABLE IF NOT EXISTS test_documents (
      id text PRIMARY KEY NOT NULL,
      value text NOT NULL
    );
  `);
}

/** Empties mutable tables between tests; migrations and append-only tables stay. */
export function truncateTestTables(): void {
  const sqlite = getSqlite();
  sqlite.pragma("foreign_keys = OFF");
  try {
    sqlite.exec(
      "DELETE FROM idempotency_keys; DELETE FROM test_documents; DELETE FROM test_probe;" +
        " DELETE FROM user_base_access; DELETE FROM session; DELETE FROM account;" +
        " DELETE FROM user; DELETE FROM equipment_types; DELETE FROM bases;",
    );
  } finally {
    sqlite.pragma("foreign_keys = ON");
  }
}

export function ensureTestUser(id = "user_test"): void {
  getSqlite()
    .prepare("INSERT OR IGNORE INTO user (id, name, email) VALUES (?, ?, ?)")
    .run(id, "Test User", `${id}@example.test`);
}

/** Inserts a user with an explicit role and active flag (RBAC tests). */
export function ensureTestUserWithRole(
  id: string,
  role: "ADMIN" | "BASE_COMMANDER" | "LOGISTICS_OFFICER",
  isActive = true,
): void {
  getSqlite()
    .prepare(
      "INSERT INTO user (id, name, email, role, is_active) VALUES (?, ?, ?, ?, ?)",
    )
    .run(id, `User ${id}`, `${id}@example.test`, role, isActive ? 1 : 0);
}

/** Inserts a base row for scope and base-access tests. */
export function ensureTestBase(
  id: string,
  code: string,
  name = `Base ${code}`,
): void {
  const now = new Date().toISOString();
  getSqlite()
    .prepare(
      "INSERT INTO bases (id, code, name, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
    )
    .run(id, code, name, now, now);
}

export function teardownTestDatabase(): void {
  const databasePath = process.env.DATABASE_PATH;
  closeDb();
  if (databasePath) {
    rmSync(dirname(databasePath), { recursive: true, force: true });
  }
}
