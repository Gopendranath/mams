import {
  type SQL,
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  like,
  lt,
  or,
  sql,
} from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Database } from "@/server/db";
import {
  assignmentItems,
  assignmentReturns,
  assignments,
} from "@/server/db/schema";
import type { Tx } from "@/server/db/tx";
import type {
  AssignedAtRow,
  AssignmentListQuery,
  AssignmentSort,
  AssignmentStatus,
  AssignmentSummaryDto,
  AssignmentReturnDto,
  OutstandingTotalRow,
} from "./types";

/**
 * The only code that reads or writes the five tables LLD 07 owns:
 * `assignments`, `assignment_items`, `assignment_returns`, `expenditures`,
 * `expenditure_items`. Siblings call the service, never this file.
 */

/** Both the singleton connection and an open transaction can run queries. */
export type DbExecutor = Database | Tx;

export type AssignmentRow = typeof assignments.$inferSelect;
export type AssignmentItemRow = typeof assignmentItems.$inferSelect;

function baseCondition(
  column: SQLiteColumn,
  baseIds: "ALL" | readonly string[],
): SQL | undefined {
  if (baseIds === "ALL") return undefined;
  if (baseIds.length === 0) return sql`1 = 0`;
  return inArray(column, [...baseIds]);
}

// ---------------------------------------------------------------------------
// assignments
// ---------------------------------------------------------------------------

export function insertAssignment(
  tx: Tx,
  row: typeof assignments.$inferInsert,
): void {
  tx.insert(assignments).values(row).run();
}

export function findHeaderById(
  executor: DbExecutor,
  assignmentId: string,
): AssignmentRow | undefined {
  return executor
    .select()
    .from(assignments)
    .where(eq(assignments.id, assignmentId))
    .get();
}

/** Guarded header projection update; returns changed rows (0 = missing). */
export function updateAssignmentProjection(
  tx: Tx,
  input: {
    assignmentId: string;
    status: AssignmentStatus;
    closedAt: string | null;
    updatedAt: string;
  },
): number {
  return tx
    .update(assignments)
    .set({
      status: input.status,
      closedAt: input.closedAt,
      updatedAt: input.updatedAt,
    })
    .where(eq(assignments.id, input.assignmentId))
    .run().changes;
}

function assignmentSortColumn(sort: AssignmentSort) {
  switch (sort) {
    case "assigned_at":
      return assignments.assignedAt;
    case "created_at":
      return assignments.createdAt;
    case "status":
      return assignments.status;
  }
}

export function listAssignments(
  tx: Tx,
  query: AssignmentListQuery,
  baseIds: "ALL" | readonly string[],
): { rows: AssignmentSummaryDto[]; total: number } {
  const search = query.q === undefined ? undefined : `%${query.q}%`;
  const conditions = [
    baseCondition(assignments.baseId, baseIds),
    query.baseId ? eq(assignments.baseId, query.baseId) : undefined,
    query.status ? eq(assignments.status, query.status) : undefined,
    query.from ? gte(assignments.assignedAt, query.from) : undefined,
    query.to ? lt(assignments.assignedAt, query.to) : undefined,
    search
      ? or(
          like(assignments.assigneeName, search),
          like(assignments.assigneeServiceNumber, search),
          like(assignments.assigneeUnit, search),
        )
      : undefined,
  ].filter((condition): condition is SQL => condition !== undefined);
  const where = and(...conditions);

  const sortColumn = assignmentSortColumn(query.sort ?? "assigned_at");
  const direction = query.order === "asc" ? asc : desc;

  const rows = tx
    .select({
      id: assignments.id,
      baseId: assignments.baseId,
      assigneeName: assignments.assigneeName,
      serviceNumber: assignments.assigneeServiceNumber,
      status: assignments.status,
      assignedAt: assignments.assignedAt,
      createdAt: assignments.createdAt,
    })
    .from(assignments)
    .where(where)
    .orderBy(direction(sortColumn), direction(assignments.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
    .all();

  // One grouped query for the page's settlement totals instead of a
  // correlated subquery per row.
  const ids = rows.map((row) => row.id);
  const outstanding = new Map<string, number>();
  if (ids.length > 0) {
    const totals = tx
      .select({
        assignmentId: assignmentItems.assignmentId,
        total: sql<number>`SUM(${assignmentItems.quantity} - ${assignmentItems.returnedQty} - ${assignmentItems.expendedQty})`,
      })
      .from(assignmentItems)
      .where(inArray(assignmentItems.assignmentId, ids))
      .groupBy(assignmentItems.assignmentId)
      .all();
    for (const row of totals) outstanding.set(row.assignmentId, row.total);
  }

  const total =
    tx
      .select({ value: sql<number>`count(*)` })
      .from(assignments)
      .where(where)
      .get()?.value ?? 0;

  return {
    rows: rows.map((row) => ({
      ...row,
      outstandingQty: outstanding.get(row.id) ?? 0,
    })),
    total,
  };
}

// ---------------------------------------------------------------------------
// assignment_items
// ---------------------------------------------------------------------------

export function insertAssignmentItem(
  tx: Tx,
  row: typeof assignmentItems.$inferInsert,
): void {
  tx.insert(assignmentItems).values(row).run();
}

export function findItemById(
  tx: Tx,
  assignmentItemId: string,
): AssignmentItemRow | undefined {
  return tx
    .select()
    .from(assignmentItems)
    .where(eq(assignmentItems.id, assignmentItemId))
    .get();
}

export function findItemsByAssignment(
  executor: DbExecutor,
  assignmentId: string,
): AssignmentItemRow[] {
  return executor
    .select()
    .from(assignmentItems)
    .where(eq(assignmentItems.assignmentId, assignmentId))
    .orderBy(asc(assignmentItems.createdAt), asc(assignmentItems.id))
    .all();
}

export interface AssignmentItemWithBase {
  id: string;
  assignmentId: string;
  baseId: string;
  equipmentTypeId: string;
  assetId: string | null;
  quantity: number;
  returnedQty: number;
  expendedQty: number;
}

export function findItemWithBase(
  tx: Tx,
  assignmentItemId: string,
): AssignmentItemWithBase | undefined {
  return tx
    .select({
      id: assignmentItems.id,
      assignmentId: assignmentItems.assignmentId,
      baseId: assignments.baseId,
      equipmentTypeId: assignmentItems.equipmentTypeId,
      assetId: assignmentItems.assetId,
      quantity: assignmentItems.quantity,
      returnedQty: assignmentItems.returnedQty,
      expendedQty: assignmentItems.expendedQty,
    })
    .from(assignmentItems)
    .innerJoin(assignments, eq(assignments.id, assignmentItems.assignmentId))
    .where(eq(assignmentItems.id, assignmentItemId))
    .get();
}

/** Guarded return projection; returns clamped item rows (0 = guard failed). */
export function addReturnedQty(
  tx: Tx,
  assignmentItemId: string,
  quantity: number,
): number {
  return tx.run(sql`
    UPDATE assignment_items
    SET returned_qty = returned_qty + ${quantity}
    WHERE id = ${assignmentItemId}
      AND returned_qty + expended_qty + ${quantity} <= quantity
  `).changes;
}

/** Guarded expenditure projection; 0 = settled or over outstanding. */
export function addExpendedQty(
  tx: Tx,
  assignmentItemId: string,
  quantity: number,
): number {
  return tx.run(sql`
    UPDATE assignment_items
    SET expended_qty = expended_qty + ${quantity}
    WHERE id = ${assignmentItemId}
      AND expended_qty + returned_qty + ${quantity} <= quantity
  `).changes;
}

// ---------------------------------------------------------------------------
// assignment_returns
// ---------------------------------------------------------------------------

export function insertReturn(
  tx: Tx,
  row: typeof assignmentReturns.$inferInsert,
): void {
  tx.insert(assignmentReturns).values(row).run();
}

export function findReturnEvents(
  executor: DbExecutor,
  assignmentId: string,
): AssignmentReturnDto[] {
  return executor
    .select({
      id: assignmentReturns.id,
      assignmentItemId: assignmentReturns.assignmentItemId,
      quantity: assignmentReturns.quantity,
      returnedAt: assignmentReturns.returnedAt,
      returnedById: assignmentReturns.returnedById,
    })
    .from(assignmentReturns)
    .innerJoin(
      assignmentItems,
      eq(assignmentItems.id, assignmentReturns.assignmentItemId),
    )
    .where(eq(assignmentItems.assignmentId, assignmentId))
    .orderBy(asc(assignmentReturns.returnedAt), asc(assignmentReturns.id))
    .all();
}

// ---------------------------------------------------------------------------
// Read models (LLD 07 §6)
// ---------------------------------------------------------------------------

/**
 * Complete snapshot of outstanding assignment quantity per
 * `(base, equipment type)`. Keys absent from the result are zero, which is
 * what LLD 04's reconciliation expects from `expectedAssigned`.
 */
export function outstandingTotals(
  tx: Tx,
  filter: { baseId?: string; equipmentTypeId?: string } = {},
): OutstandingTotalRow[] {
  return tx.all<OutstandingTotalRow>(sql`
    SELECT a.base_id AS baseId,
           i.equipment_type_id AS equipmentTypeId,
           SUM(i.quantity - i.returned_qty - i.expended_qty) AS outstandingQty
    FROM assignment_items AS i
    JOIN assignments AS a ON a.id = i.assignment_id
    WHERE 1 = 1
      ${filter.baseId !== undefined ? sql`AND a.base_id = ${filter.baseId}` : sql``}
      ${filter.equipmentTypeId !== undefined ? sql`AND i.equipment_type_id = ${filter.equipmentTypeId}` : sql``}
    GROUP BY a.base_id, i.equipment_type_id
    HAVING SUM(i.quantity - i.returned_qty - i.expended_qty) > 0
    ORDER BY a.base_id, i.equipment_type_id
  `);
}

/**
 * Historical assigned quantity as of the inclusive business date `at`
 * (HLD §5.2 `Assigned(t)`): assignment quantities entered on or before the
 * date, minus returns and expenditures dated on or before it, clamped per
 * item at zero. Only the given bases are considered.
 */
export function assignedAt(
  tx: Tx,
  filter: { baseIds: string[]; equipmentTypeId?: string; at: string },
): AssignedAtRow[] {
  if (filter.baseIds.length === 0) return [];
  return tx.all<AssignedAtRow>(sql`
    SELECT assignments.base_id AS baseId,
           i.equipment_type_id AS equipmentTypeId,
           SUM(
             MAX(
               i.quantity
                 - COALESCE(r.returned_qty, 0)
                 - COALESCE(e.expended_qty, 0),
               0
             )
           ) AS assignedQty
    FROM assignment_items AS i
    JOIN assignments ON assignments.id = i.assignment_id
    LEFT JOIN (
      SELECT assignment_item_id, SUM(quantity) AS returned_qty
      FROM assignment_returns
      WHERE date(returned_at) <= ${filter.at}
      GROUP BY assignment_item_id
    ) AS r ON r.assignment_item_id = i.id
    LEFT JOIN (
      SELECT item.assignment_item_id AS assignment_item_id,
             SUM(item.quantity) AS expended_qty
      FROM expenditure_items AS item
      JOIN expenditures AS expenditure ON expenditure.id = item.expenditure_id
      WHERE expenditure.expended_at <= ${filter.at}
      GROUP BY item.assignment_item_id
    ) AS e ON e.assignment_item_id = i.id
    WHERE assignments.assigned_at <= ${filter.at}
      AND ${inArray(assignments.baseId, filter.baseIds)}
      ${filter.equipmentTypeId !== undefined ? sql`AND i.equipment_type_id = ${filter.equipmentTypeId}` : sql``}
    GROUP BY assignments.base_id, i.equipment_type_id
    HAVING SUM(
      MAX(
        i.quantity - COALESCE(r.returned_qty, 0) - COALESCE(e.expended_qty, 0),
        0
      )
    ) > 0
    ORDER BY assignments.base_id, i.equipment_type_id
  `);
}
