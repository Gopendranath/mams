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
  sql,
} from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Database } from "@/server/db";
import { expenditureItems, expenditures } from "@/server/db/schema";
import type { Tx } from "@/server/db/tx";
import type {
  ExpenditureListQuery,
  ExpenditureSort,
  ExpenditureSummaryDto,
} from "./types";

/**
 * The only code that writes `expenditures` and `expenditure_items`.
 * `assignments`/`assignment_items` are written by the assignment repository.
 */

export type DbExecutor = Database | Tx;
export type ExpenditureRow = typeof expenditures.$inferSelect;
export type ExpenditureItemRow = typeof expenditureItems.$inferSelect;

function baseCondition(
  column: SQLiteColumn,
  baseIds: "ALL" | readonly string[],
): SQL | undefined {
  if (baseIds === "ALL") return undefined;
  if (baseIds.length === 0) return sql`1 = 0`;
  return inArray(column, [...baseIds]);
}

export function insertExpenditure(
  tx: Tx,
  row: typeof expenditures.$inferInsert,
): void {
  tx.insert(expenditures).values(row).run();
}

export function insertExpenditureItem(
  tx: Tx,
  row: typeof expenditureItems.$inferInsert,
): void {
  tx.insert(expenditureItems).values(row).run();
}

export function findExpenditureById(
  executor: DbExecutor,
  expenditureId: string,
): ExpenditureRow | undefined {
  return executor
    .select()
    .from(expenditures)
    .where(eq(expenditures.id, expenditureId))
    .get();
}

export function findExpenditureItems(
  executor: DbExecutor,
  expenditureId: string,
): ExpenditureItemRow[] {
  return executor
    .select()
    .from(expenditureItems)
    .where(eq(expenditureItems.expenditureId, expenditureId))
    .orderBy(asc(expenditureItems.createdAt), asc(expenditureItems.id))
    .all();
}

function expenditureSortColumn(sort: ExpenditureSort) {
  return sort === "created_at"
    ? expenditures.createdAt
    : expenditures.expendedAt;
}

export function listExpenditures(
  tx: Tx,
  query: ExpenditureListQuery,
  baseIds: "ALL" | readonly string[],
): { rows: ExpenditureSummaryDto[]; total: number } {
  const search = query.q === undefined ? undefined : `%${query.q}%`;
  const conditions = [
    baseCondition(expenditures.baseId, baseIds),
    query.baseId ? eq(expenditures.baseId, query.baseId) : undefined,
    query.from ? gte(expenditures.expendedAt, query.from) : undefined,
    query.to ? lt(expenditures.expendedAt, query.to) : undefined,
    search ? like(expenditures.reason, search) : undefined,
    query.equipmentTypeId
      ? sql`EXISTS (
          SELECT 1 FROM expenditure_items AS item
          WHERE item.expenditure_id = ${expenditures.id}
            AND item.equipment_type_id = ${query.equipmentTypeId}
        )`
      : undefined,
  ].filter((condition): condition is SQL => condition !== undefined);
  const where = and(...conditions);

  const sortColumn = expenditureSortColumn(query.sort ?? "expended_at");
  const direction = query.order === "asc" ? asc : desc;

  const rows = tx
    .select({
      id: expenditures.id,
      baseId: expenditures.baseId,
      expendedAt: expenditures.expendedAt,
      reason: expenditures.reason,
      recordedById: expenditures.recordedById,
      createdAt: expenditures.createdAt,
    })
    .from(expenditures)
    .where(where)
    .orderBy(direction(sortColumn), direction(expenditures.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
    .all();

  // One grouped query for the page's line totals instead of a correlated
  // subquery per row.
  const ids = rows.map((row) => row.id);
  const summaries = new Map<
    string,
    { itemCount: number; totalQuantity: number }
  >();
  if (ids.length > 0) {
    const totals = tx
      .select({
        expenditureId: expenditureItems.expenditureId,
        itemCount: sql<number>`COUNT(*)`,
        totalQuantity: sql<number>`SUM(${expenditureItems.quantity})`,
      })
      .from(expenditureItems)
      .where(inArray(expenditureItems.expenditureId, ids))
      .groupBy(expenditureItems.expenditureId)
      .all();
    for (const row of totals) {
      summaries.set(row.expenditureId, {
        itemCount: row.itemCount,
        totalQuantity: row.totalQuantity,
      });
    }
  }

  const total =
    tx
      .select({ value: sql<number>`count(*)` })
      .from(expenditures)
      .where(where)
      .get()?.value ?? 0;

  return {
    rows: rows.map((row) => ({
      ...row,
      itemCount: summaries.get(row.id)?.itemCount ?? 0,
      totalQuantity: summaries.get(row.id)?.totalQuantity ?? 0,
    })),
    total,
  };
}
