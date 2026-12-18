import { ProgrammerError } from "@/lib/errors";
import { createLogger } from "@/lib/logger";
import { type Database, getDb, getSqlite } from "./index";

/**
 * The Drizzle transaction handle. Business services receive it from
 * `withTransaction` and never open transactions themselves.
 */
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const SLOW_TRANSACTION_MS = 250;

function assertNotNested(): void {
  if (getSqlite().inTransaction) {
    throw new ProgrammerError(
      "Nested transaction: pass the existing Tx to the callee instead of opening another transaction.",
    );
  }
}

function assertSynchronous<T>(value: T): T {
  if (
    value instanceof Promise ||
    (typeof value === "object" &&
      value !== null &&
      typeof (value as { then?: unknown }).then === "function")
  ) {
    throw new ProgrammerError(
      "Transaction callbacks must be synchronous; an async callback rolled back its synchronous writes.",
    );
  }
  return value;
}

function isBusyError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return (
    code === "SQLITE_BUSY" ||
    code === "SQLITE_BUSY_SNAPSHOT" ||
    code === "SQLITE_LOCKED"
  );
}

/**
 * Runs `fn` inside one `BEGIN IMMEDIATE` transaction (the write lock is taken
 * up front), commits on return and rolls back on any throw. The callback must
 * be synchronous; a returned Promise rolls the transaction back.
 */
export function withTransaction<T>(fn: (tx: Tx) => T): T {
  assertNotNested();
  const logger = createLogger();
  const startedAt = performance.now();
  try {
    return getDb().transaction((tx) => assertSynchronous(fn(tx)), {
      behavior: "immediate",
    });
  } catch (error) {
    if (isBusyError(error)) {
      logger(
        "warn",
        { durationMs: Math.round(performance.now() - startedAt) },
        "db.busy",
      );
    }
    throw error;
  } finally {
    const durationMs = Math.round(performance.now() - startedAt);
    if (durationMs > SLOW_TRANSACTION_MS) {
      logger("warn", { durationMs }, "db.tx.slow");
    }
  }
}

/**
 * Read-only multi-query snapshot (`BEGIN DEFERRED`). Takes no write lock, so
 * WAL readers never block the writer. Must not write.
 */
export function withReadTransaction<T>(fn: (tx: Tx) => T): T {
  assertNotNested();
  return getDb().transaction((tx) => assertSynchronous(fn(tx)), {
    behavior: "deferred",
  });
}
