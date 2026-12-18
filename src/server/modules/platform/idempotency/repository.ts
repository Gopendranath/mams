import { and, eq, lte } from "drizzle-orm";
import type { Database } from "@/server/db";
import {
  type IdempotencyKey,
  type NewIdempotencyKey,
  idempotencyKeys,
} from "@/server/db/schema";
import type { Tx } from "@/server/db/tx";
import type { IdempotencyScope } from "./types";

/** Both the singleton connection and an open transaction can run queries. */
export type DbExecutor = Database | Tx;

function scopeCondition(scope: IdempotencyScope) {
  return and(
    eq(idempotencyKeys.userId, scope.userId),
    eq(idempotencyKeys.endpoint, scope.endpoint),
    eq(idempotencyKeys.key, scope.key),
  );
}

export function findIdempotencyKey(
  executor: DbExecutor,
  scope: IdempotencyScope,
): IdempotencyKey | undefined {
  return executor
    .select()
    .from(idempotencyKeys)
    .where(scopeCondition(scope))
    .get();
}

/** Deletes the row only while it is still expired. */
export function deleteExpiredIdempotencyKey(
  executor: DbExecutor,
  scope: IdempotencyScope,
  nowIso: string,
): void {
  executor
    .delete(idempotencyKeys)
    .where(and(scopeCondition(scope), lte(idempotencyKeys.expiresAt, nowIso)))
    .run();
}

/** Retention pruning: removes every expired row. */
export function deleteExpiredIdempotencyKeys(
  executor: DbExecutor,
  nowIso: string,
): void {
  executor
    .delete(idempotencyKeys)
    .where(lte(idempotencyKeys.expiresAt, nowIso))
    .run();
}

export function insertIdempotencyKey(
  executor: DbExecutor,
  row: NewIdempotencyKey,
): void {
  executor.insert(idempotencyKeys).values(row).run();
}
