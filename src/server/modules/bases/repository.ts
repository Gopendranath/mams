import { type SQL, and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { BaseScopeFilter } from "@/server/authorization/scope";
import { baseScopeCondition } from "@/server/authorization/scope";
import type { Database } from "@/server/db";
import { bases } from "@/server/db/schema";
import type { Tx } from "@/server/db/tx";
import type { BaseRow } from "./types";

/**
 * The only code that writes `bases` (LLD 03 §3). No delete method exists by
 * design (DR-4): master data is deactivated, never removed, so history and
 * RESTRICT references stay valid.
 */
export type DbExecutor = Database | Tx;

export interface BaseFilter {
  /** Restrict to an explicit id set; an empty set matches nothing. */
  ids?: readonly string[];
  isActive?: boolean;
  /** Case-insensitive substring over code and name. */
  q?: string;
  scope?: BaseScopeFilter;
}

export interface BaseOrder {
  column: "name" | "code" | "createdAt";
  direction: "asc" | "desc";
}

function toConditions(filter: BaseFilter): SQL[] {
  const conditions: SQL[] = [];
  if (filter.ids !== undefined) {
    conditions.push(
      filter.ids.length === 0 ? sql`1 = 0` : inArray(bases.id, [...filter.ids]),
    );
  }
  if (filter.isActive !== undefined) {
    conditions.push(eq(bases.isActive, filter.isActive));
  }
  if (filter.q !== undefined) {
    const term = filter.q.toLowerCase();
    conditions.push(
      sql`(instr(lower(${bases.code}), ${term}) > 0 OR instr(lower(${bases.name}), ${term}) > 0)`,
    );
  }
  if (filter.scope !== undefined) {
    const scoped = baseScopeCondition(bases.id, filter.scope);
    if (scoped !== undefined) conditions.push(scoped);
  }
  return conditions;
}

function where(filter: BaseFilter): SQL | undefined {
  const conditions = toConditions(filter);
  return conditions.length === 0 ? undefined : and(...conditions);
}

function orderBy(order: BaseOrder): SQL {
  const expression =
    order.column === "code"
      ? sql`${bases.code}`
      : order.column === "createdAt"
        ? sql`${bases.createdAt}`
        : sql`lower(${bases.name})`;
  return order.direction === "desc" ? desc(expression) : asc(expression);
}

export function findById(
  executor: DbExecutor,
  id: string,
): BaseRow | undefined {
  return executor.select().from(bases).where(eq(bases.id, id)).get();
}

export function findByCode(
  executor: DbExecutor,
  code: string,
): BaseRow | undefined {
  return executor.select().from(bases).where(eq(bases.code, code)).get();
}

export function insert(
  executor: DbExecutor,
  values: typeof bases.$inferInsert,
): void {
  executor.insert(bases).values(values).run();
}

/** Returns the number of changed rows; 0 means the id no longer exists. */
export function update(
  executor: DbExecutor,
  id: string,
  values: Partial<
    Pick<typeof bases.$inferInsert, "name" | "isActive" | "updatedAt">
  >,
): number {
  return executor.update(bases).set(values).where(eq(bases.id, id)).run()
    .changes;
}

export function list(
  executor: DbExecutor,
  filter: BaseFilter,
  order: BaseOrder = { column: "name", direction: "asc" },
  limit?: number,
  offset?: number,
): BaseRow[] {
  const query = executor
    .select()
    .from(bases)
    .where(where(filter))
    .orderBy(orderBy(order), asc(bases.id));
  if (limit === undefined) return query.all();
  return query
    .limit(limit)
    .offset(offset ?? 0)
    .all();
}

export function countRows(executor: DbExecutor, filter: BaseFilter): number {
  return (
    executor.select({ total: count() }).from(bases).where(where(filter)).get()
      ?.total ?? 0
  );
}
