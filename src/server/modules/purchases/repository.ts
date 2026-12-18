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
import type { Tx } from "@/server/db/tx";
import {
  bases,
  equipmentTypes,
  purchaseItems,
  purchases,
  user,
} from "@/server/db/schema";
import type {
  NewPurchaseItemRow,
  NewPurchaseRow,
  PurchaseListFilter,
  PurchaseListRow,
  PurchaseRow,
  PurchaseWithItems,
} from "./types";

/**
 * The only code that writes `purchases` and `purchase_items` (LLD 05 §3).
 * List/detail projections read-join `bases`, `equipment_types` and `user` for
 * display fields only; those tables are never written here.
 */

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function baseCondition(baseIds: "ALL" | readonly string[]): SQL | undefined {
  if (baseIds === "ALL") return undefined;
  if (baseIds.length === 0) return sql`1 = 0`;
  return inArray(purchases.baseId, [...baseIds]);
}

function listConditions(filter: PurchaseListFilter): SQL[] {
  return [
    baseCondition(filter.baseIds),
    filter.baseId ? eq(purchases.baseId, filter.baseId) : undefined,
    filter.from ? gte(purchases.purchaseDate, filter.from) : undefined,
    filter.to ? lt(purchases.purchaseDate, filter.to) : undefined,
    filter.equipmentTypeId
      ? sql`exists (
          select 1 from purchase_items pi
          where pi.purchase_id = ${purchases.id}
            and pi.equipment_type_id = ${filter.equipmentTypeId}
        )`
      : undefined,
    filter.q
      ? sql`${purchases.reference} LIKE ${`%${escapeLike(filter.q)}%`} ESCAPE '\\'`
      : undefined,
  ].filter((condition): condition is SQL => condition !== undefined);
}

export function insertHeader(tx: Tx, row: NewPurchaseRow): void {
  tx.insert(purchases).values(row).run();
}

export function insertItem(tx: Tx, row: NewPurchaseItemRow): void {
  tx.insert(purchaseItems).values(row).run();
}

/** Backstop for a retry after the idempotency row expired (LLD 05 §8.2). */
export function findByOperation(
  tx: Tx,
  clientOperationId: string,
): PurchaseRow | null {
  return (
    tx
      .select()
      .from(purchases)
      .where(eq(purchases.clientOperationId, clientOperationId))
      .get() ?? null
  );
}

export function findById(tx: Tx, id: string): PurchaseWithItems | null {
  const header = tx
    .select({
      purchase: purchases,
      baseCode: bases.code,
      baseName: bases.name,
      recordedByName: user.name,
    })
    .from(purchases)
    .innerJoin(bases, eq(purchases.baseId, bases.id))
    .innerJoin(user, eq(purchases.recordedBy, user.id))
    .where(eq(purchases.id, id))
    .get();
  if (!header) return null;

  const items = tx
    .select({ item: purchaseItems, equipmentTypeName: equipmentTypes.name })
    .from(purchaseItems)
    .innerJoin(
      equipmentTypes,
      eq(purchaseItems.equipmentTypeId, equipmentTypes.id),
    )
    .where(eq(purchaseItems.purchaseId, id))
    .orderBy(asc(purchaseItems.lineNo))
    .all();

  return {
    header: {
      ...header.purchase,
      baseCode: header.baseCode,
      baseName: header.baseName,
      recordedByName: header.recordedByName,
    },
    items: items.map((row) => ({
      ...row.item,
      equipmentTypeName: row.equipmentTypeName,
    })),
  };
}

/**
 * One page plus the total for the same predicate (LLD 05 §7.2). Every filter
 * is applied in SQL; `lineCount`/`totalQuantity` are correlated aggregates.
 */
export function list(
  tx: Tx,
  filter: PurchaseListFilter,
): { rows: PurchaseListRow[]; total: number } {
  const where = and(...listConditions(filter));
  const sortColumn =
    filter.sort === "purchaseDate"
      ? purchases.purchaseDate
      : purchases.recordedAt;
  const orderBy =
    filter.order === "asc"
      ? [asc(sortColumn), desc(purchases.id)]
      : [desc(sortColumn), desc(purchases.id)];

  const rows = tx
    .select({
      id: purchases.id,
      baseId: purchases.baseId,
      baseCode: bases.code,
      purchaseDate: purchases.purchaseDate,
      reference: purchases.reference,
      status: purchases.status,
      recordedAt: purchases.recordedAt,
      lineCount: sql<number>`(
        select count(*) from purchase_items pi
        where pi.purchase_id = ${purchases.id}
      )`,
      totalQuantity: sql<number>`(
        select coalesce(sum(pi.quantity), 0) from purchase_items pi
        where pi.purchase_id = ${purchases.id}
      )`,
    })
    .from(purchases)
    .innerJoin(bases, eq(purchases.baseId, bases.id))
    .where(where)
    .orderBy(...orderBy)
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize)
    .all();

  const total =
    tx.select({ value: count() }).from(purchases).where(where).get()?.value ??
    0;

  return { rows, total };
}
