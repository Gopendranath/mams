import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Tx } from "@/server/db/tx";
import { transferItems, transfers } from "@/server/db/schema";
import type {
  ListTransfersInput,
  NewTransferItemRow,
  NewTransferRow,
  TransferItemRow,
  TransferRow,
  TransferStatus,
} from "./types";

/**
 * The only code that reads or writes the two tables LLD 06 owns:
 * `transfers` and `transfer_items`. Siblings call the service, never this
 * file. The repository never imports the audit module (LLD 06 §3).
 */

export type TransferSummaryRow = TransferRow & {
  itemCount: number;
  totalQuantity: number;
};

export interface NormalizedListFilter {
  page: number;
  pageSize: number;
  status?: TransferStatus;
  baseId?: string;
  equipmentTypeId?: string;
  direction: "out" | "in" | "any";
  from?: string;
  to?: string;
  dateField: "created" | "dispatched" | "received";
  sort: "createdAt" | "dispatchedAt" | "receivedAt" | "status";
  order: "asc" | "desc";
}

/** Applies the documented defaults of `ListTransfersInput` (LLD 06 §7). */
export function normalizeListFilter(
  input: ListTransfersInput,
): NormalizedListFilter {
  return {
    page: input.page ?? 1,
    pageSize: input.pageSize ?? 25,
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.baseId !== undefined ? { baseId: input.baseId } : {}),
    ...(input.equipmentTypeId !== undefined
      ? { equipmentTypeId: input.equipmentTypeId }
      : {}),
    direction: input.direction ?? "any",
    ...(input.from !== undefined ? { from: input.from } : {}),
    ...(input.to !== undefined ? { to: input.to } : {}),
    dateField: input.dateField ?? "created",
    sort: input.sort ?? "createdAt",
    order: input.order ?? "desc",
  };
}

export interface TransferListPage {
  rows: TransferSummaryRow[];
  total: number;
  /** Operational DISPATCHED sum over the whole filtered set, not the page. */
  inTransitQuantity: number;
}

// ---------------------------------------------------------------------------
// writes
// ---------------------------------------------------------------------------

export function insert(tx: Tx, row: NewTransferRow): void {
  tx.insert(transfers).values(row).run();
}

export function insertItems(
  tx: Tx,
  items: readonly NewTransferItemRow[],
): void {
  if (items.length === 0) return;
  tx.insert(transferItems)
    .values([...items])
    .run();
}

/** Draft item replacement only; transfer headers are never hard-deleted. */
export function deleteItems(tx: Tx, transferId: string): void {
  tx.delete(transferItems)
    .where(eq(transferItems.transferId, transferId))
    .run();
}

export interface DraftPatch {
  destinationBaseId?: string;
  notes?: string | null;
  updatedAt: string;
}

/**
 * Optimistic draft guard (LLD 06 I10): id, `status = 'DRAFT'` and the
 * expected version must all match. Returns the changed row count.
 */
export function updateDraft(
  tx: Tx,
  id: string,
  expectedVersion: number,
  patch: DraftPatch,
): number {
  return tx
    .update(transfers)
    .set({ ...patch, version: sql`${transfers.version} + 1` })
    .where(
      and(
        eq(transfers.id, id),
        eq(transfers.status, "DRAFT"),
        eq(transfers.version, expectedVersion),
      ),
    )
    .run().changes;
}

export interface TransitionPatch {
  updatedAt: string;
  dispatchDate?: string;
  dispatchedAt?: string;
  dispatchedBy?: string;
  receiveDate?: string;
  receivedAt?: string;
  receivedBy?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  reversedAt?: string;
  reversedBy?: string;
}

/**
 * Conditional status update (LLD 06 §5.1): the row count is the guard. A
 * replay of dispatch/receive/reverse changes nothing and returns 0.
 */
export function transition(
  tx: Tx,
  id: string,
  from: TransferStatus,
  to: TransferStatus,
  patch: TransitionPatch,
): number {
  return tx
    .update(transfers)
    .set({ ...patch, status: to, version: sql`${transfers.version} + 1` })
    .where(and(eq(transfers.id, id), eq(transfers.status, from)))
    .run().changes;
}

// ---------------------------------------------------------------------------
// reads
// ---------------------------------------------------------------------------

export function findById(tx: Tx, id: string): TransferRow | undefined {
  return tx.select().from(transfers).where(eq(transfers.id, id)).get();
}

export function findItems(tx: Tx, transferId: string): TransferItemRow[] {
  return tx
    .select()
    .from(transferItems)
    .where(eq(transferItems.transferId, transferId))
    .orderBy(asc(transferItems.equipmentTypeId), asc(transferItems.id))
    .all();
}

function scopeCondition(baseIds: "ALL" | readonly string[]): SQL | undefined {
  if (baseIds === "ALL") return undefined;
  if (baseIds.length === 0) return sql`1 = 0`;
  return or(
    inArray(transfers.sourceBaseId, [...baseIds]),
    inArray(transfers.destinationBaseId, [...baseIds]),
  );
}

function listConditions(
  filter: NormalizedListFilter,
  baseIds: "ALL" | readonly string[],
): SQL[] {
  const conditions: SQL[] = [];
  const scope = scopeCondition(baseIds);
  if (scope) conditions.push(scope);

  if (filter.baseId !== undefined) {
    const baseId = filter.baseId;
    if (filter.direction === "out") {
      conditions.push(eq(transfers.sourceBaseId, baseId));
    } else if (filter.direction === "in") {
      conditions.push(eq(transfers.destinationBaseId, baseId));
    } else {
      const either = or(
        eq(transfers.sourceBaseId, baseId),
        eq(transfers.destinationBaseId, baseId),
      );
      if (either) conditions.push(either);
    }
  } else if (filter.direction !== "any" && baseIds !== "ALL") {
    // Scope already covers both sides; narrow it to the requested direction.
    conditions.push(
      baseIds.length === 0
        ? sql`1 = 0`
        : inArray(
            filter.direction === "out"
              ? transfers.sourceBaseId
              : transfers.destinationBaseId,
            [...baseIds],
          ),
    );
  }

  if (filter.status !== undefined) {
    conditions.push(eq(transfers.status, filter.status));
  }
  if (filter.equipmentTypeId !== undefined) {
    conditions.push(sql`exists (
      select 1 from ${transferItems}
      where ${transferItems.transferId} = ${transfers.id}
        and ${transferItems.equipmentTypeId} = ${filter.equipmentTypeId}
    )`);
  }

  const dateColumn =
    filter.dateField === "dispatched"
      ? transfers.dispatchDate
      : filter.dateField === "received"
        ? transfers.receiveDate
        : transfers.createdAt;
  if (filter.from !== undefined) {
    conditions.push(gte(dateColumn, filter.from));
  }
  if (filter.to !== undefined) {
    // Half-open [from, to): an ISO timestamp compares correctly against the
    // YYYY-MM-DD prefix, and business dates compare lexicographically.
    conditions.push(lt(dateColumn, filter.to));
  }

  return conditions;
}

function sortColumn(filter: NormalizedListFilter) {
  switch (filter.sort) {
    case "dispatchedAt":
      return transfers.dispatchedAt;
    case "receivedAt":
      return transfers.receivedAt;
    case "status":
      return transfers.status;
    default:
      return transfers.createdAt;
  }
}

/**
 * One page of summaries plus the total and the operational in-transit badge.
 * The scope predicate is part of the SQL, never a post-filter.
 */
export function list(
  tx: Tx,
  filter: NormalizedListFilter,
  baseIds: "ALL" | readonly string[],
): TransferListPage {
  const where = and(...listConditions(filter, baseIds));
  const direction = filter.order === "asc" ? asc : desc;
  const column = sortColumn(filter);

  const headerRows = tx
    .select()
    .from(transfers)
    .where(where)
    .orderBy(direction(column), direction(transfers.id))
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize)
    .all();

  const total =
    tx.select({ value: count() }).from(transfers).where(where).get()?.value ??
    0;

  const ids = headerRows.map((row) => row.id);
  const aggregates =
    ids.length === 0
      ? []
      : tx
          .select({
            transferId: transferItems.transferId,
            itemCount: count(),
            totalQuantity: sql<number>`coalesce(sum(${transferItems.quantity}), 0)`,
          })
          .from(transferItems)
          .where(inArray(transferItems.transferId, ids))
          .groupBy(transferItems.transferId)
          .all();
  const aggregateById = new Map(aggregates.map((row) => [row.transferId, row]));

  const rows: TransferSummaryRow[] = headerRows.map((row) => {
    const aggregate = aggregateById.get(row.id);
    return {
      ...row,
      itemCount: aggregate?.itemCount ?? 0,
      totalQuantity: aggregate?.totalQuantity ?? 0,
    };
  });

  const inTransitQuantity =
    tx
      .select({
        value: sql<number>`coalesce(sum(${transferItems.quantity}), 0)`,
      })
      .from(transfers)
      .innerJoin(transferItems, eq(transferItems.transferId, transfers.id))
      .where(and(where, eq(transfers.status, "DISPATCHED")))
      .get()?.value ?? 0;

  return { rows, total, inTransitQuantity };
}
