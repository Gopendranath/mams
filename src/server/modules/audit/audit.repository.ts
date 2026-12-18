import {
  type SQL,
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  lt,
  sql,
} from "drizzle-orm";
import type { Database } from "@/server/db";
import { auditLogs, user } from "@/server/db/schema";
import type { Tx } from "@/server/db/tx";
import type { AuditLogRow, AuditQuery, AuditScope } from "./audit.types";

/** Both the singleton connection and an open transaction can run queries. */
export type DbExecutor = Database | Tx;

export type NewAuditLog = typeof auditLogs.$inferInsert;

/**
 * Append-only write path (AUD-1): a plain INSERT, no upsert and no
 * `INSERT OR REPLACE`, which could delete a row without firing the delete
 * trigger.
 */
export function insertAuditLog(executor: DbExecutor, row: NewAuditLog): void {
  executor.insert(auditLogs).values(row).run();
}

function toConditions(query: AuditQuery, scope: AuditScope): SQL[] {
  const filters: SQL[] = [];

  // AUD-8: the scope predicate is part of the SQL, never a post-filter.
  if (scope.kind === "in") {
    filters.push(
      scope.baseIds.length === 0
        ? sql`1 = 0`
        : inArray(auditLogs.baseId, [...scope.baseIds]),
    );
  }
  if (query.baseId !== undefined) {
    filters.push(eq(auditLogs.baseId, query.baseId));
  }
  if (query.entityType !== undefined) {
    filters.push(eq(auditLogs.entityType, query.entityType));
  }
  if (query.entityId !== undefined) {
    filters.push(eq(auditLogs.entityId, query.entityId));
  }
  if (query.actorId !== undefined) {
    filters.push(eq(auditLogs.actorId, query.actorId));
  }
  if (query.action !== undefined) {
    filters.push(eq(auditLogs.action, query.action));
  }
  // Half-open [from, to) over ISO-8601 UTC strings: text comparison is
  // chronological because every stored timestamp uses the same layout.
  if (query.from !== undefined) {
    filters.push(gte(auditLogs.createdAt, `${query.from}T00:00:00.000Z`));
  }
  if (query.to !== undefined) {
    filters.push(lt(auditLogs.createdAt, `${query.to}T00:00:00.000Z`));
  }

  return filters;
}

export interface AuditLogPage {
  rows: AuditLogRow[];
  total: number;
}

/**
 * One page plus the total for the same predicate. Ordering is
 * `(created_at, id)` in the requested direction, so equal timestamps never
 * shuffle between pages.
 */
export function findAuditLogPage(
  executor: DbExecutor,
  query: AuditQuery,
  scope: AuditScope,
): AuditLogPage {
  const where = and(...toConditions(query, scope));
  const direction = query.order === "asc" ? asc : desc;

  const rows = executor
    .select({
      id: auditLogs.id,
      actorId: auditLogs.actorId,
      actorName: user.name,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      baseId: auditLogs.baseId,
      beforeJson: auditLogs.beforeJson,
      afterJson: auditLogs.afterJson,
      correlationId: auditLogs.correlationId,
      ipAddress: auditLogs.ipAddress,
      userAgent: auditLogs.userAgent,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .leftJoin(user, eq(auditLogs.actorId, user.id))
    .where(where)
    .orderBy(direction(auditLogs.createdAt), direction(auditLogs.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
    .all();

  const total =
    executor.select({ value: count() }).from(auditLogs).where(where).get()
      ?.value ?? 0;

  return { rows, total };
}
