import { type SQL, and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "@/server/db";
import { equipmentTypes } from "@/server/db/schema";
import type { Tx } from "@/server/db/tx";
import type { EquipmentTypeRow } from "./types";

/**
 * The only code that writes `equipment_types` (LLD 03 §3). No delete method
 * exists by design (DR-4): rows are deactivated, so documents and audit
 * history keep valid references.
 */
export type DbExecutor = Database | Tx;

export interface EquipmentTypeFilter {
  /** Restrict to an explicit id set; an empty set matches nothing. */
  ids?: readonly string[];
  isActive?: boolean;
  /** Case-insensitive substring over the name. */
  q?: string;
  category?: EquipmentTypeRow["category"];
  trackingMode?: EquipmentTypeRow["trackingMode"];
}

export interface EquipmentTypeOrder {
  column: "name" | "category" | "createdAt";
  direction: "asc" | "desc";
}

function toConditions(filter: EquipmentTypeFilter): SQL[] {
  const conditions: SQL[] = [];
  if (filter.ids !== undefined) {
    conditions.push(
      filter.ids.length === 0
        ? sql`1 = 0`
        : inArray(equipmentTypes.id, [...filter.ids]),
    );
  }
  if (filter.isActive !== undefined) {
    conditions.push(eq(equipmentTypes.isActive, filter.isActive));
  }
  if (filter.q !== undefined) {
    const term = filter.q.toLowerCase();
    conditions.push(sql`instr(lower(${equipmentTypes.name}), ${term}) > 0`);
  }
  if (filter.category !== undefined) {
    conditions.push(eq(equipmentTypes.category, filter.category));
  }
  if (filter.trackingMode !== undefined) {
    conditions.push(eq(equipmentTypes.trackingMode, filter.trackingMode));
  }
  return conditions;
}

function where(filter: EquipmentTypeFilter): SQL | undefined {
  const conditions = toConditions(filter);
  return conditions.length === 0 ? undefined : and(...conditions);
}

function orderBy(order: EquipmentTypeOrder): SQL {
  const expression =
    order.column === "category"
      ? sql`${equipmentTypes.category}`
      : order.column === "createdAt"
        ? sql`${equipmentTypes.createdAt}`
        : sql`lower(${equipmentTypes.name})`;
  return order.direction === "desc" ? desc(expression) : asc(expression);
}

export function findById(
  executor: DbExecutor,
  id: string,
): EquipmentTypeRow | undefined {
  return executor
    .select()
    .from(equipmentTypes)
    .where(eq(equipmentTypes.id, id))
    .get();
}

/** Case-insensitive business-key lookup (the UNIQUE index is NOCASE). */
export function findByName(
  executor: DbExecutor,
  name: string,
): EquipmentTypeRow | undefined {
  return executor
    .select()
    .from(equipmentTypes)
    .where(sql`lower(${equipmentTypes.name}) = ${name.toLowerCase()}`)
    .get();
}

export function insert(
  executor: DbExecutor,
  values: typeof equipmentTypes.$inferInsert,
): void {
  executor.insert(equipmentTypes).values(values).run();
}

/** Returns the number of changed rows; 0 means the id no longer exists. */
export function update(
  executor: DbExecutor,
  id: string,
  values: Partial<
    Pick<
      typeof equipmentTypes.$inferInsert,
      "name" | "category" | "unitOfMeasure" | "isActive" | "updatedAt"
    >
  >,
): number {
  return executor
    .update(equipmentTypes)
    .set(values)
    .where(eq(equipmentTypes.id, id))
    .run().changes;
}

export function list(
  executor: DbExecutor,
  filter: EquipmentTypeFilter,
  order: EquipmentTypeOrder = { column: "name", direction: "asc" },
  limit?: number,
  offset?: number,
): EquipmentTypeRow[] {
  const query = executor
    .select()
    .from(equipmentTypes)
    .where(where(filter))
    .orderBy(orderBy(order), asc(equipmentTypes.id));
  if (limit === undefined) return query.all();
  return query
    .limit(limit)
    .offset(offset ?? 0)
    .all();
}

export function countRows(
  executor: DbExecutor,
  filter: EquipmentTypeFilter,
): number {
  return (
    executor
      .select({ total: count() })
      .from(equipmentTypes)
      .where(where(filter))
      .get()?.total ?? 0
  );
}
